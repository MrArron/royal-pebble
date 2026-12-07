package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.HttpRequest
import io.github.mrarron.royalpebble.royal.HttpResponse
import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.royal.RoyalAuth
import io.github.mrarron.royalpebble.royal.RoyalCalendar
import io.github.mrarron.royalpebble.royal.ShipSession
import io.github.mrarron.royalpebble.royal.ShipWifiTest
import io.github.mrarron.royalpebble.royal.Transport
import io.github.mrarron.royalpebble.royal.parseJson
import io.github.mrarron.royalpebble.store.CruiseStore
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.util.Base64

/** Calendar entries to stars, with a made-up sailing. */
class CalendarStarsTest {
    @get:Rule val folder = TemporaryFolder()

    private val quiz = "Made-Up Quiz|2099-01-02|10:00|Test Lounge"
    private val raffle = "Pretend Raffle®: Day 1|2099-01-02|15:00|Sample Deck"
    private val show = "Invented Show|2099-01-03|19:00|Test Theater"
    private val lateShow = "Invented Show|2099-01-03|21:00|Test Theater"

    private fun store(): CruiseStore {
        val store = CruiseStore(folder.newFolder())
        store.write(CruiseStore.BUNDLE, parseJson("""{"ship":{"code":"ZZ","name":"Test"},"sailDate":"2099-01-01",
            "schedule":{"published":true,"fields":["title","date","time","venue","cat"],
            "venues":["Test Lounge","Sample Deck","Test Theater"],"cats":[["Fun",""],["Shore excursions",""]],
            "events":[["Made-Up Quiz","2099-01-02","10:00",0,0],
              ["Pretend Raffle®: Day 1","2099-01-02","15:00",1,0],
              ["Invented Show","2099-01-03","19:00",2,0],
              ["Invented Show","2099-01-03","21:00",2,0],
              ["Imaginary Boat Trip","2099-01-04","09:00",1,1]]}}""") as JsonObject)
        return store
    }

    private fun item(title: String, date: String, time: String, venue: String = "") = PlannedItem(title, date, time, venue)
    private val quizItem = item("Made-Up Quiz", "2099-01-02", "10:00", "Test Lounge")
    /** The loose match: case, punctuation and the venue don't count. */
    private val raffleItem = item("PRETEND RAFFLE - day 1", "2099-01-02", "15:00", "Somewhere else")
    private val showItem = item("Invented Show", "2099-01-03", "19:00", "Test Theater")

    @Test
    fun starsTheMatchesAndASecondRunAddsNothing() {
        val store = store()
        val items = listOf(quizItem, raffleItem, showItem, item("Not On The Schedule", "2099-01-02", "11:00"),
            item("Imaginary Boat Trip", "2099-01-04", "09:00"), item("Made-Up Quiz", "", ""))
        assertEquals(CalendarStars.Result(6, 3, 3, 0, 0, 3), CalendarStars.apply(store, items, 1000))
        assertEquals(setOf(quiz, raffle, show), store.stars().keys)
        assertEquals(CalendarStars.Result(6, 3, 0, 3, 0, 3), CalendarStars.apply(store, items, 2000))
    }

    @Test
    fun removesOnlyItsOwnUntouchedStars() {
        val store = store()
        store.applyStarChanges(mapOf(show to true), nowMs = 500)
        CalendarStars.apply(store, listOf(quizItem, raffleItem, showItem), 1000)
        // The raffle is unstarred and starred again by hand: now it is the user's.
        store.applyStarChanges(mapOf(raffle to false), nowMs = 1500)
        store.applyStarChanges(mapOf(raffle to true), nowMs = 1600)
        val late = item("Invented Show", "2099-01-03", "21:00", "Test Theater")
        val r = CalendarStars.apply(store, listOf(late), 2000)
        assertEquals(1, r.removed)
        assertEquals(setOf(show, raffle, lateShow), store.stars().keys)
    }

    @Test
    fun aStarRemovedByHandStaysOff() {
        val store = store()
        CalendarStars.apply(store, listOf(quizItem), 1000)
        store.applyStarChanges(mapOf(quiz to false), nowMs = 1500)
        assertEquals(0, CalendarStars.apply(store, listOf(quizItem), 2000).added)
        assertEquals(emptySet<String>(), store.stars().keys)
    }

    @Test
    fun anAfterMidnightEntryDatedTheNextDayStillMatches() {
        val store = store()
        val bundle = store.bundle()!!.toString().replace("\"2099-01-02\",\"10:00\"", "\"2099-01-02\",\"01:00\"")
        store.write(CruiseStore.BUNDLE, parseJson(bundle) as JsonObject)
        assertEquals(1, CalendarStars.apply(store, listOf(item("Made-Up Quiz", "2099-01-03", "01:00")), 1000).added)
    }

    @Test
    fun anEmptyCalendarRemovesNothing() {
        val store = store()
        CalendarStars.apply(store, listOf(quizItem), 1000)
        assertEquals(0, CalendarStars.apply(store, emptyList(), 2000).removed)
        assertEquals(setOf(quiz), store.stars().keys)
    }

    // -------------------------------------------------------- reading the calendar

    private val nowMs = 1_800_000_000_000L
    private fun token(minutes: Long): String {
        val payload = """{"sub":"ACC1","exp":${(nowMs + minutes * 60_000) / 1000}}"""
        return "h." + Base64.getUrlEncoder().withoutPadding().encodeToString(payload.toByteArray()) + ".s"
    }

    private val reply = """{"data":{"orders":{"items":[
        {"product":{"title":"Made-Up Quiz","venue":{"title":"Test Lounge"},"locationName":null},
         "offering":{"id":"o1","dateTime":"2099-01-02T10:00:00Z"}},
        {"product":{"title":"Undated","venue":null,"locationName":"Sample Deck"},"offering":{"id":"o2","dateTime":null}}]}}}"""

    private class Fake(val answer: (HttpRequest) -> HttpResponse) : Transport {
        val urls = mutableListOf<String>()
        override fun send(request: HttpRequest): HttpResponse {
            urls += request.url
            return answer(request)
        }
    }

    @Test
    fun readsWithANewSignInThenAloneWithTheSavedOne() {
        val first = Fake {
            if ("profileBookings" in it.url) HttpResponse(200, """{"payload":{"profileBookings":[
                {"shipCode":"ZZ","sailDate":"20990101","passengerId":"P1","bookingId":"B1"}]}}""")
            else HttpResponse(200, reply)
        }
        val auth = RoyalAuth(token(60), "ACC1")
        val got = RoyalCalendar(first) { nowMs }.read(auth, "someone@example.com", "ZZ", "20990101", null)
        assertEquals(listOf("Made-Up Quiz|2099-01-02|10:00|Test Lounge", "Undated|||Sample Deck"),
            got.items!!.map { "${it.title}|${it.date}|${it.time}|${it.venue}" })
        assertNotNull(got.keep)

        val onBoard = Fake { HttpResponse(200, reply) }
        val kept = ShipSession.decode(got.keep!!.encode())
        val later = RoyalCalendar(onBoard) { nowMs + 30 * 60_000 }.read(null, "someone@example.com", "ZZ", "20990101", kept)
        assertEquals(listOf(ShipWifiTest.CALENDAR_URL), onBoard.urls)
        assertEquals("saved", later.signIn)
        assertEquals(2, later.items!!.size)

        val expired = Fake { HttpResponse(200, reply) }
        val tooLate = RoyalCalendar(expired) { nowMs + 61 * 60_000 }.read(null, "someone@example.com", "ZZ", "20990101", kept)
        assertEquals("the saved sign-in has run out", tooLate.problem)
        assertEquals(emptyList<String>(), expired.urls)
        val other = RoyalCalendar(expired) { nowMs }.read(null, "someone@example.com", "ZZ", "20990301", kept)
        assertNull(other.items)
        assertEquals(emptyList<String>(), expired.urls)
    }

    @Test
    fun anotherSailingsBookingIsNotUsed() {
        val fake = Fake { HttpResponse(200, """{"payload":{"profileBookings":[
            {"shipCode":"ZZ","sailDate":"20990301","passengerId":"P2","bookingId":"B2"}]}}""") }
        val got = RoyalCalendar(fake) { nowMs }.read(RoyalAuth(token(60), "ACC1"), "someone@example.com", "ZZ", "20990101", null)
        assertEquals("no booking for this sailing", got.problem)
        assertEquals(1, fake.urls.size)
    }

    @Test
    fun marksSurviveARemovedStarAndKeepUnmatchedEntries() {
        val store = store()
        val other = item("Not On The Schedule", "2099-01-02", "11:00", "Pretend Room")
        CalendarStars.apply(store, listOf(quizItem, other), 1000)
        store.applyStarChanges(mapOf(quiz to false), nowMs = 1500)
        CalendarStars.apply(store, listOf(quizItem, other), 2000)
        assertEquals(setOf(quiz), CalendarMarks.fromRoyal(store))
        assertEquals(listOf("Not On The Schedule"), CalendarMarks.others(store).map { it.title })
        CalendarMarks.setByHand(store, show, true)
        assertEquals(setOf(show), CalendarMarks.byHand(store))
        CalendarMarks.setByHand(store, show, false)
        assertEquals(emptySet<String>(), CalendarMarks.byHand(store))
    }
}
