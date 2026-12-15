package io.github.mrarron.royalpebble.royal

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.UnknownHostException
import java.util.Base64

/** The Ship Wi-Fi test's requests and report, with made-up replies. */
class ShipWifiTestTest {
    private val nowMs = 1_800_000_000_000L

    /** A made-up token: sub ACC1, expiring [minutes] after [nowMs]. */
    private fun token(minutes: Long): String {
        val payload = """{"sub":"ACC1","exp":${(nowMs + minutes * 60_000) / 1000}}"""
        return "h." + Base64.getUrlEncoder().withoutPadding().encodeToString(payload.toByteArray()) + ".s"
    }

    private val bookings = """{"payload":{"profileBookings":[
        {"shipCode":"ZZ","sailDate":"20990110","passengerId":"P1","bookingId":"B1"},
        {"shipCode":"ZZ","sailDate":"20990301","passengerId":"P2","bookingId":"B2"}]}}"""
    private val calendar = """{"data":{"orders":{"__typename":"OrderItemsResultSuccess",
        "items":[{"offering":{"id":"SECRET-OFFERING"}},{"offering":{"id":"o2"}}]}}}"""
    private val ship = mapOf("environment-marker" to "ship", "environment-ship-code" to "ZZ")

    private class Fake(val reply: (HttpRequest) -> HttpResponse) : Transport {
        val calls = mutableListOf<HttpRequest>()
        override fun send(request: HttpRequest): HttpResponse {
            calls += request
            return reply(request)
        }
        val hosts get() = calls.map { it.url.substringAfter("://").substringBefore('/') }
    }

    private fun online(calendarReply: HttpResponse = HttpResponse(200, calendar, mapOf("environment-marker" to "shore"))) = Fake {
        when {
            it.url == RoyalClient.LOGIN_URL -> HttpResponse(200, """{"access_token":"${token(60)}"}""")
            "profileBookings" in it.url -> HttpResponse(200, bookings)
            else -> calendarReply
        }
    }

    /** The ship's Wi-Fi as hoped: only api.rccl.com resolves. */
    private fun onBoard(calendarReply: HttpResponse = HttpResponse(200, calendar, ship)) = Fake {
        if (it.url == ShipWifiTest.CALENDAR_URL) calendarReply else throw UnknownHostException("blocked")
    }

    private fun run(fake: Fake, saved: ShipSession? = null, at: Long = nowMs, email: String? = "someone@example.com") =
        ShipWifiTest(fake, now = { at }, requestId = { "req-1" })
            .run(email, if (email == null) null else "made-up-password", "ZZ", "20990301", "20990101", saved)

    @Test
    fun onlineSignsInAndAsksEachAddressOnce() {
        val fake = online()
        val r = run(fake)
        assertEquals(listOf("www.royalcaribbean.com", "aws-prd.api.rccl.com", "api.rccl.com"), fake.hosts)
        assertEquals(2, r.items)
        assertTrue(r.passed)
        assertEquals("new", r.session)
        assertEquals("shore", r.marker)
        assertNotNull(r.keep)
        val calendarCall = fake.calls.last()
        assertEquals("POST", calendarCall.method)
        assertFalse(calendarCall.followRedirects)
        // The shown sailing's booking, not the soonest one.
        assertTrue(""""passengerId":"P2"""" in calendarCall.body!!)
        assertTrue(""""sailingId":"ZZ20990301"""" in calendarCall.body!!)
        assertFalse("mutation" in calendarCall.body!!)
    }

    @Test
    fun onBoardUsesTheSavedSignIn() {
        val kept = ShipSession.decode(run(online()).keep!!.encode())
        val fake = onBoard()
        val r = run(fake, saved = kept, at = nowMs + 30 * 60_000)
        assertEquals(listOf("www.royalcaribbean.com", "api.rccl.com"), fake.hosts)
        assertEquals("failed (UnknownHostException)", r.signIn)
        assertEquals("not asked", r.bookings)
        assertEquals(2, r.items)
        assertEquals("saved", r.session)
        assertEquals("ship", r.marker)
        assertEquals("ZZ", r.shipCode)
        assertNull("the older sign-in stays", r.keep)
        assertTrue(r.logLine(), "session=saved, session_age=30m, expires in 30m" in r.logLine())
    }

    @Test
    fun aRefusedCalendarSaysWhatKindOfRefusalNeverItsText() {
        val body = """{"errors":[{"message":"secret words","extensions":{"code":"UNAUTHENTICATED"}}]}"""
        val refused = HttpResponse(401, body, mapOf("www-authenticate" to "Bearer realm=\"x\"", "server" to "AkamaiGHost"))
        val r = run(onBoard(refused), saved = run(online()).keep)
        assertEquals("HTTP 401", r.calendar)
        val line = r.logLine()
        assertTrue(line, "challenge=Bearer" in line && "server=AkamaiGHost" in line && "code=UNAUTHENTICATED" in line)
        assertFalse(line, "secret" in line)
    }

    @Test
    fun anExpiredSavedSignInIsStillTriedAndSaysSo() {
        val kept = run(online()).keep
        val r = run(onBoard(HttpResponse(401, "{}", ship)), saved = kept, at = nowMs + 26 * 60 * 60_000L)
        assertEquals("HTTP 401", r.calendar)
        assertFalse(r.passed)
        assertTrue(r.logLine(), "expired 25h0m ago" in r.logLine())
    }

    @Test
    fun aSignInWithoutTheBookingsListUsesTheSavedIds() {
        val kept = run(online()).keep
        val fake = Fake {
            when {
                it.url == RoyalClient.LOGIN_URL -> HttpResponse(200, """{"access_token":"${token(90)}"}""")
                it.url == ShipWifiTest.CALENDAR_URL -> HttpResponse(200, calendar)
                else -> throw UnknownHostException("blocked")
            }
        }
        val r = run(fake, saved = kept)
        assertEquals("failed (UnknownHostException)", r.bookings)
        assertEquals("new", r.session)
        assertEquals(2, r.items)
    }

    @Test
    fun withNoSignInAtAllOnlyTheAddressIsTried() {
        val fake = onBoard(HttpResponse(400, "{}", ship))
        val r = run(fake, email = null)
        assertEquals(listOf("api.rccl.com"), fake.hosts)
        assertEquals("GET", fake.calls[0].method)
        assertEquals("none", r.session)
        assertEquals("HTTP 400", r.calendar)
        assertEquals("ship", r.marker)
    }

    @Test
    fun anotherAccountsSavedSignInIsNotUsed() {
        val kept = run(online()).keep
        val r = run(onBoard(), saved = kept, email = "other@example.com")
        assertEquals("none", r.session)
    }

    @Test
    fun aWifiSignInPageShowsAsARedirect() {
        val kept = run(online()).keep
        val portal = HttpResponse(302, "", mapOf("location" to "https://portal.example.com/buy?x=1"))
        val r = run(onBoard(portal), saved = kept)
        assertEquals("redirected to portal.example.com", r.calendarNote)
        assertFalse(r.passed)
    }

    @Test
    fun theReportHoldsNothingPersonal() {
        val r = run(online())
        val said = (r.lines() + r.logLine() + r.toString() + r.keep.toString()).joinToString("\n")
        for (secret in listOf("someone@", "made-up-password", "ACC1", "P2", "B2", "SECRET-OFFERING", token(60))) {
            assertFalse(secret, secret in said)
        }
    }

    @Test
    fun aDamagedSavedSignInIsIgnored() {
        assertNull(ShipSession.decode(null))
        assertNull(ShipSession.decode("not json"))
        assertNull(ShipSession.decode("{}"))
    }
}
