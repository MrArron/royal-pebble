package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.parseJson
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

/** Phone reminders and the planner file, with a made-up sailing (no real cruise data). */
class PhoneAlertsTest {
    private val zone = ZoneId.of("UTC")
    private fun ms(s: String) = ZonedDateTime.parse(s + "Z[UTC]").toInstant().toEpochMilli()

    private val bundle = parseJson("""{"format":"cruise-watch","v":1,"generated":"2099-01-01T00:00:00Z",
        "ship":{"code":"ZZ","name":"Test Ship"},"sailDate":"2099-01-01",
        "itinerary":[{"day":1,"date":"2099-01-01","port":"Testville","code":"TST","type":"EMBARK","arrive":null,"depart":"16:00"},
          {"day":2,"date":"2099-01-02","port":"Made-Up Bay","code":"MUB","type":"DOCKED","arrive":"08:00","depart":"17:00"},
          {"day":3,"date":"2099-01-03","port":"Cruising","code":"CRU","type":"CRUISING","arrive":null,"depart":null}],
        "schedule":{"published":true,"fields":["title","venue","cat","date","time","minutes","featured","reservation"],
          "venues":["Test Lounge","Test Theater"],"cats":[["Fun",""]],
          "events":[["Made-Up Quiz",0,0,"2099-01-02","10:00",45,0,0],
                    ["Invented Show",1,0,"2099-01-03","19:00",60,1,1],
                    ["Unstarred Thing",0,0,"2099-01-02","11:00",30,0,0]]},
        "mine":{"stateroom":"0000","deck":"1"}}""") as JsonObject
    private val quiz = "Made-Up Quiz|2099-01-02|10:00|Test Lounge"
    private val show = "Invented Show|2099-01-03|19:00|Test Theater"
    private val settings = JsonObject(emptyMap())

    @Test fun eventReminderIsLeadMinutesBefore() {
        val r = PhoneReminders.plan(bundle, mapOf(quiz to true), settings, ms("2099-01-02T00:00:00"), zone)
        val q = r.single { it.kind == PhoneReminders.KIND_REMINDER }
        assertEquals(ms("2099-01-02T09:45:00"), q.atMs)   // default lead 15
        assertEquals("Made-Up Quiz", q.title)
        assertTrue(q.text.contains("Test Lounge"))
    }

    @Test fun unstarredAndPastAreLeftOut() {
        assertTrue(PhoneReminders.plan(bundle, emptyMap(), settings, ms("2099-01-02T00:00:00"), zone).none { it.kind == PhoneReminders.KIND_REMINDER })
        assertTrue(PhoneReminders.plan(bundle, mapOf(quiz to true), settings, ms("2099-01-02T09:50:00"), zone).none { it.kind == PhoneReminders.KIND_REMINDER })
    }

    @Test fun allAboardWarnsAtPortDaysOnly() {
        val r = PhoneReminders.plan(bundle, emptyMap(), settings, ms("2099-01-02T00:00:00"), zone).filter { it.kind == PhoneReminders.KIND_ALL_ABOARD }
        assertEquals(1, r.size)                               // 30 min period: one buzz; the sea day has none
        assertEquals(ms("2099-01-02T16:00:00"), r.single().atMs) // depart 17:00 minus 30 buffer = 16:30, minus 30
    }

    @Test fun reserveAlertListsStarredUnreservedEventsOfTomorrow() {
        val now = ms("2099-01-02T00:00:00")
        val r = PhoneReminders.plan(bundle, mapOf(show to true), settings, now, zone).single { it.kind == PhoneReminders.KIND_RESERVE }
        assertEquals(ms("2099-01-02T20:00:00"), r.atMs)
        assertTrue(r.text.contains("Invented Show"))
        val reserved = PhoneReminders.plan(bundle, mapOf(show to true, "R|$show" to true), settings, now, zone)
        assertTrue(reserved.none { it.kind == PhoneReminders.KIND_RESERVE })
    }

    @Test fun horizonLimitsToTwoDays() {
        val r = PhoneReminders.plan(bundle, mapOf(show to true), settings, ms("2099-01-01T00:00:00"), zone)
        assertTrue(r.none { it.title == "Invented Show" && it.kind == PhoneReminders.KIND_REMINDER })
    }

    @Test fun plannerFileDropsBookingDetailsAndRoundTrips() {
        val text = PlannerFile.build(bundle, "RPPLAN1:abc:END")
        assertFalse(text.contains("stateroom"))
        assertFalse(text.contains("\"mine\""))
        val p = PlannerFile.parse(text) as PlannerFile.Parsed.Ok
        assertEquals("RPPLAN1:abc:END", p.planText)
        assertNull(p.bundle!!["mine"])
        assertEquals("ZZ", (p.bundle["ship"] as JsonObject)["code"].toString().trim('"'))
    }

    @Test fun barePlanAndJunkAreHandled() {
        assertTrue(PlannerFile.parse("Test Ship\nRPPLAN1:abc:END") is PlannerFile.Parsed.Ok)
        assertNull((PlannerFile.parse("RPPLAN1:abc:END") as PlannerFile.Parsed.Ok).bundle)
        assertTrue(PlannerFile.parse("hello") is PlannerFile.Parsed.Error)
        assertTrue(PlannerFile.parse("{\"format\":\"other\"}") is PlannerFile.Parsed.Error)
        assertTrue(PlannerFile.parse("") is PlannerFile.Parsed.Error)
    }

    @Test fun fileNameIsSafe() {
        assertEquals("royal-pebble-planner-ZZ-2099-01-01.txt", PlannerFile.fileName("ZZ", "2099-01-01"))
        assertEquals("royal-pebble-planner--.txt", PlannerFile.fileName("../", "/"))
    }
}
