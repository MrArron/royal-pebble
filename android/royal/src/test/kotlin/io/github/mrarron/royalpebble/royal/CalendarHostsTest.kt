package io.github.mrarron.royalpebble.royal

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/** The calendar's host fallback: api.rccl.com refuses (401), aws-prd.api.rccl.com answers, and the app remembers. */
class CalendarHostsTest {
    private val nowMs = 1_800_000_000_000L
    private val calendar = """{"data":{"orders":{"__typename":"OrderItemsResultSuccess","items":[
        {"product":{"title":"Made Up Show","venue":{"title":"Theater"}},"offering":{"dateTime":"2099-03-02T20:00:00Z"}}]}}}"""

    private fun token(): String {
        val payload = """{"sub":"ACC1","exp":${(nowMs + 40 * 3_600_000) / 1000}}"""
        return "h." + Base64.getUrlEncoder().withoutPadding().encodeToString(payload.toByteArray()) + ".s"
    }

    private val session get() = ShipSession("someone@example.com", token(), "ACC1", "P1", "B1", "ZZ", "20990301", nowMs)

    private class Fake(val answer: (String) -> HttpResponse) : Transport {
        val urls = mutableListOf<String>()
        override fun send(request: HttpRequest): HttpResponse { urls += request.url; return answer(request.url) }
        val hosts get() = urls.map { CalendarHosts.label(it) }
    }

    private fun shipOnly(apiStatus: Int = 401) = Fake {
        if (it == CalendarHosts.API) HttpResponse(apiStatus, "{}") else HttpResponse(200, calendar)
    }

    private fun read(fake: Fake, store: CalendarHosts.Store?, at: Long = nowMs, variant: CalendarVariants.Variant? = null) =
        RoyalCalendar(fake, store) { at }.read(null, "someone@example.com", "ZZ", "20990301", session, variant = variant)

    @Test
    fun fallsBackToTheOtherHostOn401AndRemembersIt() {
        val fake = shipOnly()
        val store = CalendarHosts.MemoryStore()
        val r = read(fake, store)
        assertEquals(listOf("api.rccl.com", "aws-prd.api.rccl.com"), fake.hosts)
        assertEquals(1, r.items?.size)
        assertEquals(CalendarHosts.AWS, r.hostUrl)
        assertEquals(CalendarHosts.AWS, store.url)
        assertTrue("api.rccl.com HTTP 401" in r.hostNote && "answered by aws-prd.api.rccl.com" in r.hostNote)
    }

    @Test
    fun nextReadGoesStraightToTheRememberedHost() {
        val store = CalendarHosts.MemoryStore()
        read(shipOnly(), store)
        val fake = shipOnly()
        val r = read(fake, store, at = nowMs + 60_000)
        assertEquals(listOf("aws-prd.api.rccl.com"), fake.hosts)
        assertEquals("answered by aws-prd.api.rccl.com", r.hostNote)
    }

    @Test
    fun asksTheUsualHostAgainAfterTheRetryGap() {
        val store = CalendarHosts.MemoryStore()
        read(shipOnly(), store)
        val shore = Fake { HttpResponse(200, calendar) }
        val r = read(shore, store, at = nowMs + CalendarHosts.RETRY_MS + 1)
        assertEquals(listOf("api.rccl.com"), shore.hosts)
        assertEquals(CalendarHosts.API, store.url)
        assertEquals("", r.hostNote)
    }

    @Test
    fun aChangeOfNetworkAsksTheUsualHostAtOnce() {
        val store = CalendarHosts.MemoryStore()
        read(shipOnly(), store)
        CalendarHosts.askAgain(store)
        val shore = Fake { HttpResponse(200, calendar) }
        read(shore, store, at = nowMs + 60_000)
        assertEquals(listOf("api.rccl.com"), shore.hosts)
        assertEquals(CalendarHosts.API, store.url)
    }

    @Test
    fun theUsualHostIsAskedAgainOnlyOncePerDayOnTheSameNetwork() {
        assertEquals(24L * 60 * 60 * 1000, CalendarHosts.RETRY_MS)
        val store = CalendarHosts.MemoryStore()
        read(shipOnly(), store)
        val fake = shipOnly()
        read(fake, store, at = nowMs + 7L * 60 * 60 * 1000)
        assertEquals(listOf("aws-prd.api.rccl.com"), fake.hosts)
    }

    @Test
    fun theReadCarriesRoyalsShipOrShoreLabel() {
        val fake = Fake { HttpResponse(200, calendar, mapOf("environment-marker" to "ship")) }
        assertEquals("ship", read(fake, CalendarHosts.MemoryStore()).marker)
    }

    @Test
    fun retryThatIsStillRefusedFallsBackAndWaitsAgain() {
        val store = CalendarHosts.MemoryStore()
        read(shipOnly(), store)
        val later = nowMs + CalendarHosts.RETRY_MS + 1
        val fake = shipOnly()
        read(fake, store, at = later)
        assertEquals(listOf("api.rccl.com", "aws-prd.api.rccl.com"), fake.hosts)
        assertEquals(CalendarHosts.AWS, store.url)
        val next = shipOnly()
        read(next, store, at = later + 60_000)
        assertEquals(listOf("aws-prd.api.rccl.com"), next.hosts)
    }

    @Test
    fun whenBothRefuseTheProblemKeepsHttp401AndNamesBoth() {
        val fake = Fake { HttpResponse(401, "{}") }
        val r = read(fake, CalendarHosts.MemoryStore())
        assertNull(r.items)
        assertTrue("HTTP 401" in r.problem!!)
        assertTrue("api.rccl.com HTTP 401" in r.problem!! && "aws-prd.api.rccl.com HTTP 401" in r.problem!!)
    }

    @Test
    fun anUnreachableOtherHostKeepsTheFirstRefusal() {
        val fake = Fake { if (it == CalendarHosts.API) HttpResponse(401, "{}") else throw java.net.UnknownHostException("blocked") }
        val store = CalendarHosts.MemoryStore()
        val r = read(fake, store)
        assertNull(r.items)
        assertEquals(CalendarHosts.API, r.hostUrl)
        assertTrue("calendar HTTP 401" in r.problem!! && "UnknownHostException" in r.problem!!)
        assertNull(store.url)
    }

    @Test
    fun otherFailuresDoNotTryTheOtherHost() {
        val fake = Fake { HttpResponse(500, "{}") }
        val r = read(fake, CalendarHosts.MemoryStore())
        assertEquals(listOf("api.rccl.com"), fake.hosts)
        assertNull(r.items)
    }

    @Test
    fun aLockedInHostVariantAsksOnlyThatHost() {
        val fake = shipOnly()
        val r = read(fake, CalendarHosts.MemoryStore(), variant = CalendarVariants.HOST_AWS)
        assertEquals(listOf("aws-prd.api.rccl.com"), fake.hosts)
        assertNotNull(r.items)
    }

    @Test
    fun noStoreStillFallsBack() {
        val fake = shipOnly()
        assertEquals(1, read(fake, null).items?.size)
        assertEquals(listOf("api.rccl.com", "aws-prd.api.rccl.com"), fake.hosts)
    }

    @Test
    fun theWritesGoToTheHostThatAnswered() {
        val sent = mutableListOf<String>()
        val t = Transport { sent += it.url; HttpResponse(200, """{"data":{"addReminder":{"__typename":"RemindersResultSuccess","reminderItems":[]}}}""") }
        RoyalReminders(t, session, { nowMs }, CalendarHosts.AWS).add("7:30 pm", 2, "T", "d")
        assertEquals(listOf(CalendarHosts.AWS), sent)
    }
}
