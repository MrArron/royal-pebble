package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.HttpRequest
import io.github.mrarron.royalpebble.royal.HttpResponse
import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.royal.RoyalCalendar
import io.github.mrarron.royalpebble.royal.RoyalReminders
import io.github.mrarron.royalpebble.royal.ShipSession
import io.github.mrarron.royalpebble.royal.Transport
import io.github.mrarron.royalpebble.royal.parseJson
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The two reminder writes and the self-test, against a pretend Royal with made-up ids. */
class RoyalRemindersTest {
    private val session = ShipSession("a@example.test", "tok", "ACC1", "P1", "B1", "ZZ", "20990101", 0)

    /** A pretend reminder list that answers add and delete the way Royal does: with the whole list. */
    private class PretendRoyal(val putAt: String? = null, val refuseDelete: Boolean = false) : Transport {
        val calls = ArrayList<JsonObject>()
        val rows = ArrayList<Triple<String, String, String>>() // id, dateTime, title
        private var n = 0
        override fun send(request: HttpRequest): HttpResponse {
            val body = parseJson(request.body!!) as JsonObject
            calls += body
            val v = body["variables"] as JsonObject
            fun s(k: String) = (v[k] as JsonPrimitive).content
            return when (body["operationName"].toString().trim('"')) {
                "MobileAppCalendarAddReminder" -> {
                    n++
                    val date = putAt ?: "2099-01-0${(v["dayNumber"] as JsonPrimitive).content.toInt()}"
                    val hhmm = Regex("""(\d+):(\d+) (am|pm)""").matchEntire(s("time"))!!.destructured.let { (h, m, ap) ->
                        val hh = h.toInt() % 12 + if (ap == "pm") 12 else 0
                        "%02d:%s".format(hh, m)
                    }
                    rows += Triple("rem-$n", "${date}T$hhmm:00", s("title"))
                    HttpResponse(200, list("addReminder"))
                }
                "MobileAppCalendarDeleteReminder" -> {
                    if (refuseDelete) return HttpResponse(200, """{"data":{"deleteReminder":{"__typename":"RemindersExceptions","exceptions":[{"exceptionType":"NOT_ALLOWED","code":"E42"}]}}}""")
                    val before = list("deleteReminder")
                    rows.removeAll { it.first == s("reminderId") }
                    HttpResponse(200, if (staleDeleteAnswer) before else list("deleteReminder"))
                }
                else -> HttpResponse(500, "")
            }
        }
        fun list(op: String) = """{"data":{"$op":{"__typename":"RemindersResultSuccess","reminderItems":[""" +
            rows.joinToString(",") { """{"reminderId":"${it.first}","dateTime":"${it.second}","title":"${it.third}"}""" } + "]}}}"
        fun readBack() = ReadBack(RoyalCalendar.parse(calendar(), true), RoyalCalendar.shape(calendar()))
        /** Reminders only show in the calendar after this many reads (Royal being slow to list them). */
        var lag = 0
        /** A delete that answers with the list from before it. */
        var staleDeleteAnswer = false
        fun calendar(): String {
            if (lag > 0) { lag--; return """{"data":{"orders":{"items":[]},"reminders":{"__typename":"RemindersResultSuccess","reminderItems":[]}}}""" }
            return calendarNow()
        }
        private fun calendarNow() = """{"data":{"orders":{"items":[]},"reminders":{"reminderItems":[""" +
            rows.joinToString(",") { """{"reminderId":"${it.first}","dateTime":"${it.second}","title":"${it.third}"}""" } + "]}}}"
    }

    private fun writer(royal: PretendRoyal) = RoyalReminderWriter(RoyalReminders(royal, session), "2099-01-01", emptySet())

    @Test
    fun clockIsTheTimePickersForm() {
        assertEquals("7:30 pm", RoyalReminders.clock("19:30"))
        assertEquals("12:00 pm", RoyalReminders.clock("12:00"))
        assertEquals("12:15 am", RoyalReminders.clock("00:15"))
        assertEquals("9:05 am", RoyalReminders.clock("09:05"))
        assertNull(RoyalReminders.clock("25:00"))
        assertNull(RoyalReminders.clock(""))
    }

    @Test
    fun addSendsTheRoyalAppsVariablesAndFindsTheNewId() {
        val royal = PretendRoyal()
        val event = Event("A Very Long Made-Up Event Title Over Limit", "Test Lounge", "Fun", "", "2099-01-03", "19:30",
            60, false, false, false, null, null, null, null)
        val got = writer(royal).add(event)
        assertEquals("rem-1", got.pushed!!.id)
        val v = royal.calls.single()["variables"] as JsonObject
        assertEquals("B1", (v["reservationId"] as JsonPrimitive).content)
        assertEquals("ZZ20990101", (v["sailingId"] as JsonPrimitive).content)
        assertEquals("7:30 pm", (v["time"] as JsonPrimitive).content)
        assertEquals("3", (v["dayNumber"] as JsonPrimitive).content)
        assertEquals(35, (v["title"] as JsonPrimitive).content.length)
    }

    @Test
    fun royalRefusalsGiveACodeNeverItsText() {
        val royal = PretendRoyal(refuseDelete = true)
        val w = writer(royal)
        val p = w.create("7:00 pm", 2, "X", "").pushed!!
        assertEquals("refused: NOT_ALLOWED/E42", w.remove(p))
    }

    @Test
    fun selfTestPassesWhenRoyalKeepsTheDayAndTimeAndDeletes() {
        val royal = PretendRoyal()
        val r = StarSyncSelfTest.run(writer(royal), "2099-01-01", { royal.readBack() })
        assertTrue(r.log, r.ok)
        assertTrue(royal.rows.isEmpty())
    }

    @Test
    fun selfTestFailsAndCleansUpWhenRoyalPutsItElsewhere() {
        val royal = PretendRoyal(putAt = "2099-02-02")
        val r = StarSyncSelfTest.run(writer(royal), "2099-01-01", { royal.readBack() })
        assertFalse(r.ok)
        assertTrue(r.log, r.log.contains("not 2099-01-02 12:00"))
        assertTrue(royal.rows.isEmpty())
    }

    @Test
    fun selfTestHandsBackAReminderItCouldNotDelete() {
        val royal = PretendRoyal(refuseDelete = true)
        val r = StarSyncSelfTest.run(writer(royal), "2099-01-01", { royal.readBack() })
        assertFalse(r.ok)
        assertEquals("rem-1", r.leftover!!.id)
    }

    @Test
    fun remindersJoinTheCalendarOnlyWhenAsked() {
        val body = """{"data":{"orders":{"items":[]},"reminders":{"reminderItems":[
            {"reminderId":"r1","dateTime":"2099-01-02T10:00:00","title":"Made-Up Quiz"}]}}}"""
        assertTrue(RoyalCalendar.parse(body)!!.isEmpty())
        val items: List<PlannedItem> = RoyalCalendar.parse(body, true)!!
        assertEquals("r1", items.single().reminderId)
        assertEquals("10:00", items.single().time)
    }

    @Test
    fun selfTestWaitsForARemindersSlowToAppear() {
        val royal = PretendRoyal().also { it.lag = 1 }
        val r = StarSyncSelfTest.run(writer(royal), "2099-01-01", { royal.readBack() }, pause = {})
        assertTrue(r.log, r.ok)
    }

    @Test
    fun selfTestLogsTheOutlineWhenTheReminderNeverAppears() {
        val royal = PretendRoyal().also { it.lag = 9 }
        val r = StarSyncSelfTest.run(writer(royal), "2099-01-01", { royal.readBack() }, pause = {})
        assertFalse(r.ok)
        assertTrue(r.log, r.log.contains("after 3 read(s)") && r.log.contains("type=RemindersResultSuccess items=1") && r.log.contains("reminders=0"))
        assertFalse(r.log.contains(StarSyncSelfTest.TITLE))
        assertTrue(royal.rows.isEmpty())
    }

    @Test
    fun aStaleDeleteAnswerIsCheckedAgainstTheCalendar() {
        val royal = PretendRoyal().also { it.staleDeleteAnswer = true }
        val w = RoyalReminderWriter(RoyalReminders(royal, session), "2099-01-01", emptySet(), confirmGone = { id -> royal.rows.none { it.first == id } })
        val r = StarSyncSelfTest.run(w, "2099-01-01", { royal.readBack() }, pause = {})
        assertTrue(r.log, r.ok)
        val strict = PretendRoyal().also { it.staleDeleteAnswer = true }
        val r2 = StarSyncSelfTest.run(writer(strict), "2099-01-01", { strict.readBack() }, pause = {})
        assertFalse(r2.ok)
        assertTrue(r2.log, r2.log.contains("still listed"))
    }

    @Test
    fun anEarlierTestReminderDeletedByHandDoesNotBlockTheNextTry() {
        val royal = PretendRoyal(refuseDelete = true)
        val old = StarSync.Pushed("gone-1", "12:00 pm", 2, StarSyncSelfTest.TITLE, "")
        val w = writer(royal)
        // Refused delete of an id the calendar no longer lists: carry on.
        val r = StarSyncSelfTest.run(w, "2099-01-01", { ReadBack(emptyList(), "none") }, old = old, pause = {})
        assertTrue(r.log, r.log.contains("delete failed")) // moved on to the new test, whose delete is refused
        assertFalse(r.log.contains("earlier test reminder"))
    }

    @Test
    fun aRefusedWriteIsAskedOnTheOtherAddressOnceAndTheLogNamesBoth() {
        val royal = PretendRoyal()
        val urls = ArrayList<String>()
        val t = Transport { req ->
            urls += req.url
            if (req.url.contains("aws-prd")) royal.send(req) else HttpResponse(401, "{}")
        }
        val lines = ArrayList<String>()
        val w = RoyalReminderWriter(RoyalReminders(t, session), "2099-01-01", emptySet(), trace = { lines += it })
        val got = w.create("7:00 pm", 2, "X", "")
        assertEquals("rem-1", got.pushed!!.id)
        assertEquals(2, urls.size)
        assertTrue(lines.single(), lines.single().contains("api.rccl.com HTTP 401") || lines.single().contains("host=aws-prd.api.rccl.com after api.rccl.com HTTP 401"))
        // The next write goes straight to the address that answered.
        w.create("8:00 pm", 2, "Y", "")
        assertEquals(3, urls.size)
    }

    @Test
    fun aWriteRefusedOnBothAddressesNamesBothAndStops() {
        val urls = ArrayList<String>()
        val t = Transport { urls += it.url; HttpResponse(401, "{}") }
        val w = RoyalReminderWriter(RoyalReminders(t, session), "2099-01-01", emptySet())
        val got = w.create("7:00 pm", 2, "X", "")
        assertNull(got.pushed)
        assertEquals(2, urls.size)
        assertTrue(got.problem, got.problem!!.contains("api.rccl.com HTTP 401") && got.problem!!.contains("on aws-prd.api.rccl.com"))
    }

    @Test
    fun anUnreadableCalendarIsNotCalledStillListed() {
        val royal = PretendRoyal().also { it.staleDeleteAnswer = true }
        val w = RoyalReminderWriter(RoyalReminders(royal, session), "2099-01-01", emptySet(), confirmGone = { null })
        val p = w.create("7:00 pm", 2, "X", "").pushed!!
        assertTrue(w.remove(p)!!.contains("could not be read"))
    }
}
