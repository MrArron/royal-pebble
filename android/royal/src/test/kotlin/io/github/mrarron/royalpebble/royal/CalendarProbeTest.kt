package io.github.mrarron.royalpebble.royal

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The calendar probe against a made-up Royal that refuses one kind of request. */
class CalendarProbeTest {
    private val calendar = """{"data":{"orders":{"items":[{"product":{"title":"Made Up Show"},"offering":{"dateTime":"2099-01-12T19:00:00Z"}}]}}}"""
    private val refusal = """{"errors":[{"message":"secret words","extensions":{"code":"UNAUTHENTICATED"}}]}"""
    private val session = ShipSession("someone@example.com", "TOKEN-SECRET", "ACC1", "P1", "R1", "ZZ", "20990110", 0L)

    private class Fake(val reply: (HttpRequest) -> HttpResponse) : Transport {
        val calls = mutableListOf<HttpRequest>()
        override fun send(request: HttpRequest): HttpResponse { calls += request; return reply(request) }
    }

    private fun probe(fake: Fake, lines: MutableList<String>, networks: List<Pair<String, Transport>> = listOf("default" to fake),
                      login: () -> RoyalAuth? = { RoyalAuth("NEW-TOKEN-SECRET", "ACC1") }) =
        CalendarProbe(networks, login, facts = { listOf("dns api.rccl.com: 192.0.2.1 in 5 ms") }, now = { 1_000L }, pause = {}, requestId = { "r" }, log = { lines += it })

    /** Refuses a request that carries an Authorization header; the Access-Token alone is enough. */
    private fun picky() = Fake {
        when {
            !it.url.startsWith("https://api.rccl.com/en/royal/mobile/graphql") -> HttpResponse(404, "<html>no</html>")
            it.headers.keys.any { k -> k.equals("Authorization", true) } -> HttpResponse(401, refusal, mapOf("server" to "Edge", "x-akamai-grn" to "abc"))
            else -> HttpResponse(200, calendar, mapOf("environment-marker" to "ship"))
        }
    }

    @Test fun findsTheVariationThatWorksAndSaysSo() {
        val lines = mutableListOf<String>()
        val p = probe(picky(), lines)
        p.run(session, "someone@example.com", "ZZ", "20990110", "20990101")
        assertEquals(listOf("shape:token-only"), p.worked().map { it.key })
        assertTrue(lines.any { it.startsWith("FOUND shape:token-only") })
        assertTrue(lines.any { "<<< WORKED" in it })
    }

    @Test fun nothingIsFoundWhenTheNormalRequestWorks() {
        val lines = mutableListOf<String>()
        val p = probe(Fake { HttpResponse(200, calendar) }, lines)
        p.run(session, "someone@example.com", "ZZ", "20990110", "20990101")
        assertTrue(p.worked().isEmpty())
        assertFalse(lines.any { "FOUND" in it })
    }

    @Test fun aWorkingOtherNetworkIsFoundAndLinesHaveNoSecrets() {
        val refused = Fake { HttpResponse(401, refusal, mapOf("x-akamai-grn" to "abc")) }
        val ok = Fake { HttpResponse(200, calendar) }
        val lines = mutableListOf<String>()
        val p = probe(refused, lines, listOf("default" to refused, "cellular" to ok))
        p.run(session, "someone@example.com", "ZZ", "20990110", "20990101")
        assertTrue(p.worked().any { it.key == "net:cellular" })
        val all = lines.joinToString("\n")
        assertFalse(all, "TOKEN-SECRET" in all || "NEW-TOKEN" in all || "secret words" in all || "Made Up Show" in all || "someone@" in all)
        assertTrue(all, "bot[x-akamai-grn]" in all)
        assertTrue(all, "code=UNAUTHENTICATED" in all)
    }

    @Test fun withNoSavedSignInItStillSignsInAndAsks() {
        val lines = mutableListOf<String>()
        val bookings = """{"payload":{"profileBookings":[{"shipCode":"ZZ","sailDate":"20990110","passengerId":"P1","bookingId":"B1"}]}}"""
        val fake = Fake { if ("profileBookings" in it.url) HttpResponse(200, bookings) else HttpResponse(200, calendar) }
        probe(fake, lines).run(null, "someone@example.com", "ZZ", "20990110", "20990101")
        assertTrue(lines.any { it.startsWith("0 start") })
        assertTrue(lines.any { "5 sign-in new token" in it })
    }

    @Test fun aFailedNewSignInIsLoggedNotThrown() {
        val lines = mutableListOf<String>()
        probe(picky(), lines, login = { throw RoyalException("no") }).run(session, "someone@example.com", "ZZ", "20990110", "20990101")
        assertTrue(lines.any { "failed" in it && "5 sign-in" in it })
    }

    @Test fun variantsFindTheirOwnKeys() {
        assertNotNull(CalendarVariants.byKey("shape:get"))
        assertNotNull(CalendarVariants.byKey("host:aws"))
        assertNull(CalendarVariants.byKey("shape:nope"))
        val r = HttpRequest("POST", ShipWifiTest.CALENDAR_URL, mapOf("Authorization" to "x", "appKey" to "k"), "{}")
        assertFalse(CalendarVariants.byKey("shape:token-only")!!.apply(r).headers.containsKey("Authorization"))
        assertEquals(CalendarProbe.OTHER_HOST_CALENDAR, CalendarVariants.HOST_AWS.apply(r).url)
    }
}
