package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.FakeRoyal
import io.github.mrarron.royalpebble.royal.RoyalClient
import io.github.mrarron.royalpebble.royal.RoyalParse
import io.github.mrarron.royalpebble.store.CruiseStore
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.Instant
import java.time.ZoneId

/** A download with login adds the account's other booked sailings (the shared made-up fixture books HM 2027-03-06 and WN 2028-01-01). */
class BookedSailingsTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private val ship = RoyalParse.Ship("HM", "Harmony of the Seas")
    private val login = DownloadService.Login("me@example.com", "pw")
    private val wnItinerary = """{"payload":{"sailingInfo":[{"itinerary":{"events":[
        {"day":1,"port":{"portName":"Miami","portCode":"MIA","portType":"EMBARK",
         "arrivalDateTime":"20280101T000000","departureDateTime":"20280101T163000"}}]}}]}}"""

    private fun service(fake: FakeRoyal, s: CruiseStore) = DownloadService(
        RoyalClient(fake, sleep = {}, now = { Instant.parse("2026-11-13T17:00:00Z") }), s,
        ZoneId.of("UTC"), { Instant.parse("2026-11-13T17:24:00Z").toEpochMilli() })

    @Test
    fun aLoginDownloadAddsTheOtherBookedSailingWithoutShowingIt() {
        val s = CruiseStore(File(tmp.root, "c"))
        val fake = FakeRoyal(replies = mapOf("/v3/ships/WN/sailDate/20280101" to wnItinerary))
        val out = service(fake, s).download(ship, "2027-03-06", login, addBooked = true) as DownloadOutcome.Done
        assertEquals(listOf("WN 2028-01-01"), out.added)
        assertEquals(emptyList<String>(), out.addFailed)
        assertEquals("HM", s.sailing()!!.shipCode)                               // still shows the one downloaded
        assertEquals(listOf("2027-03-06" to true, "2028-01-01" to false), s.sailings().map { it.sailing.sailDate to it.active })
        assertTrue(s.key("WN", "2028-01-01") in s.marks().auto)
        assertEquals(1, fake.calls.count { it.path.endsWith("oauth2/access_token") })   // one sign-in for both
        // The next download finds it kept: nothing more to add, and nothing more asked of Royal for it.
        val again = FakeRoyal(replies = mapOf("/v3/ships/WN/sailDate/20280101" to wnItinerary))
        val out2 = service(again, s).download(ship, "2027-03-06", login, addBooked = true) as DownloadOutcome.Done
        assertEquals(emptyList<String>(), out2.added)
        assertFalse(again.calls.any { "/WN/" in it.path })
    }

    @Test
    fun aRemovedSailingIsNotAddedAgainUntilItIsDownloadedOnPurpose() {
        val s = CruiseStore(File(tmp.root, "c"))
        val fake = { FakeRoyal(replies = mapOf("/v3/ships/WN/sailDate/20280101" to wnItinerary)) }
        service(fake(), s).download(ship, "2027-03-06", login, addBooked = true)
        assertTrue(s.remove("WN", "2028-01-01", "2026-11-13"))
        val out = service(fake(), s).download(ship, "2027-03-06", login, addBooked = true) as DownloadOutcome.Done
        assertEquals(emptyList<String>(), out.added)
        assertEquals(1, s.sailings().size)
        // Downloading it in Trip brings it back, and it is no longer remembered as removed.
        service(fake(), s).download(RoyalParse.Ship("WN", "Wonder of the Seas"), "2028-01-01", login)
        assertFalse(s.key("WN", "2028-01-01") in s.marks().removed)
        assertEquals("WN", s.sailing()!!.shipCode)
    }

    @Test
    fun noAddingWithoutAskingOrWithoutLoginAndAFailureIsNamed() {
        val s = CruiseStore(File(tmp.root, "c"))
        val plain = service(FakeRoyal(), s).download(ship, "2027-03-06", login) as DownloadOutcome.Done
        assertEquals(emptyList<String>(), plain.added)                          // not asked (background refresh)
        assertEquals(1, s.sailings().size)
        // Royal has no itinerary for it yet: skipped and named, the download itself is fine.
        val out = service(FakeRoyal(), s).download(ship, "2027-03-06", login, addBooked = true) as DownloadOutcome.Done
        assertEquals(emptyList<String>(), out.added)
        assertEquals(1, out.addFailed.size)
        assertTrue(out.addFailed[0], out.addFailed[0].startsWith("WN 2028-01-01: "))
        assertEquals(1, s.sailings().size)
    }

    @Test
    fun bookedSailingsAreReadOnceEachAndSkipCancelledOnes() {
        val list = Json.parseToJsonElement("""[
            {"shipCode":"wn","sailDate":"20280101","numberOfNights":7},
            {"shipCode":"WN","sailDate":"2028-01-01"},
            {"shipCode":"HM","sailDate":"20270306","bookingStatus":"CX"},
            {"shipCode":"OA","sailDate":"2027-05"},
            {"sailDate":"20270101"},
            {"shipCode":"AL","sailDate":"20270101","numberOfNights":"4"}]""") as kotlinx.serialization.json.JsonArray
        assertEquals(listOf(RoyalParse.BookedSailing("AL", "2027-01-01", null), RoyalParse.BookedSailing("WN", "2028-01-01", 7)),
            RoyalParse.bookedSailings(list))
    }

    // ------------------------------------------------------------ past sailings and the default

    private fun bundle(ship: String, date: String, last: String): JsonObject = Json.parseToJsonElement(
        """{"format":"cruise-watch","v":1,"ship":{"code":"$ship","name":"$ship"},"sailDate":"$date",
            "itinerary":[{"day":1,"date":"$date"},{"day":2,"date":"$last"}],"schedule":{"events":[]}}""") as JsonObject

    @Test
    fun aSailingThatEndedMovesToPastAndTheSoonestToComeIsShown() {
        val s = CruiseStore(File(tmp.root, "c"))
        s.saveDownload(bundle("XX", "2027-05-01", "2027-05-08"), "a")
        s.saveDownload(bundle("YY", "2027-03-01", "2027-03-05"), "b")
        s.saveDownload(bundle("HM", "2027-01-01", "2027-01-08"), "c")           // shown
        assertEquals("2027-01-08", s.sailing()!!.lastDate)
        // Still sailing on its last day: nothing moves.
        assertEquals(CruiseStore.Archived(emptyList(), null), s.archiveEnded("2027-01-08"))
        val r = s.archiveEnded("2027-01-09")
        assertEquals(listOf("HM"), r.archived.map { it.shipCode })
        assertEquals("YY", r.switchedTo!!.shipCode)
        assertEquals("YY", s.sailing()!!.shipCode)
        assertTrue(s.isArchived(s.sailings().first { it.sailing.shipCode == "HM" }.sailing))
        // The user shows the past one again on purpose: it stays shown (archived once only).
        s.activate("HM", "2027-01-01")
        assertEquals(CruiseStore.Archived(emptyList(), null), s.archiveEnded("2027-01-10"))
        assertEquals("HM", s.sailing()!!.shipCode)
        // Removing the shown one: the soonest from today takes over, as before.
        s.remove("HM", "2027-01-01", "2027-01-10")
        assertEquals("YY", s.sailing()!!.shipCode)
    }

    @Test
    fun aBookingThatEndedIsNotAdded() {
        val s = CruiseStore(File(tmp.root, "c"))
        val booked = listOf(RoyalParse.BookedSailing("AA", "2026-11-01", 7), RoyalParse.BookedSailing("BB", "2026-11-10", 7),
            RoyalParse.BookedSailing("CC", "2026-11-13", null))
        // AA ended Nov 8; BB is under way; CC sails today.
        assertEquals(listOf("BB", "CC"), s.missingBooked(booked, "2026-11-13").map { it.shipCode })
        assertNull(s.sailing())
    }
}
