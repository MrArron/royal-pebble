package io.github.mrarron.royalpebble.royal

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.IOException
import java.net.URI
import java.util.UUID

/**
 * Settings > Ship Wi-Fi test: a diagnostic for one question, whether the Royal app's own calendar request
 * works over a ship's Wi-Fi without an internet package. One tap sends at most one request of each kind,
 * with no retries: the usual sign-in, the bookings list (only after a sign-in), then the calendar query on
 * api.rccl.com (the Royal app's address on shore and on board). Read-only. Nothing it fetches is kept or
 * shown beyond counts; it feeds no other part of the app.
 *
 * The usual sign-in and bookings list use other addresses, which a ship's Wi-Fi may block. So a sign-in
 * that worked is returned as [ShipWifiResult.keep], for the app to store encrypted and hand back as `saved`.
 */
class ShipWifiTest(
    private val transport: Transport,
    private val now: () -> Long = System::currentTimeMillis,
    private val requestId: () -> String = { UUID.randomUUID().toString() },
    /** Which calendar address worked last ([CalendarHosts]); null asks api.rccl.com only. */
    private val hosts: CalendarHosts.Store? = null,
) {
    companion object {
        const val CALENDAR_URL = "https://api.rccl.com/en/royal/mobile/graphql"
        /** The Royal app version named in the calendar request, as the app names its own. */
        const val APP_VERSION = "1.82.1"
        const val MARKER_HEADER = "environment-marker"
        const val SHIP_HEADER = "environment-ship-code"

        /** The Royal app's MobileAppCalendarScheduledActivities query, cut down to title, time and venue. */
        const val QUERY = "query MobileAppCalendarScheduledActivities(\$passengerId: String!, \$reservationId: String!, " +
            "\$sailingId: SailingIdScalar!) { orders(passengerId: \$passengerId, reservationId: \$reservationId, " +
            "sailingId: \$sailingId, filter: { includeNonRevenueProducts: true }) { __typename " +
            "... on OrderItemsResultSuccess { items { product { title locationName venue { title } } " +
            "offering { id dateTime } } } } }"
    }

    /** What went over the wire for one request: a status and headers, or the kind of failure. */
    internal class Sent(val status: Int, val headers: Map<String, String>, val body: String, val failure: String?) {
        /** "HTTP 200", or the exception's class name (UnknownHostException, SSLHandshakeException, ...). */
        val label: String get() = failure ?: "HTTP $status"
    }

    private var last: Sent? = null

    private val recording = Transport { request ->
        try {
            transport.send(request).also { last = Sent(it.status, it.headers, it.body, null) }
        } catch (e: IOException) {
            last = Sent(0, emptyMap(), "", e.javaClass.simpleName)
            throw e
        }
    }

    /** The calendar request's answer, and which address gave it. [notes] say which addresses refused first. */
    internal class OnHost(val reply: Sent, val url: String, val notes: List<String>)

    /**
     * Sends a calendar-address request ([build] makes it for an address) to the address that worked last, and on a
     * refusal (401 or 403) to the other one. The one that answers 200 is remembered. [tryOther] false asks only [only].
     */
    internal fun sendOnHosts(build: (String) -> HttpRequest, only: String? = null): OnHost {
        val order = if (only != null) listOf(only) else CalendarHosts.order(hosts, now())
        val notes = ArrayList<String>()
        var reply: Sent? = null
        var used = order.first()
        for ((i, url) in order.withIndex()) {
            used = url
            val r = send(build(url))
            if (i > 0 && r.failure != null && reply != null) {
                // The other address did not answer at all: the first one's refusal is what gets reported.
                notes += "${CalendarHosts.label(url)} ${r.label}"
                used = order[i - 1]
                break
            }
            reply = r
            if (r.failure == null && r.status == 200) {
                CalendarHosts.worked(hosts, url, now())
                break
            }
            if (i < order.lastIndex && r.failure == null && CalendarHosts.refused(r.status)) {
                notes += "${CalendarHosts.label(url)} ${r.label}"
                continue
            }
            break
        }
        return OnHost(reply!!, used, notes)
    }

    internal fun send(request: HttpRequest): Sent {
        try {
            recording.send(request)
        } catch (e: IOException) {
            // recorded above
        }
        return last!!
    }

    /**
     * Runs the test. [ship] and [date8] name the sailing the app shows (null: the account's next one).
     * [saved] is the sign-in kept by an earlier run. Blocks; run off the main thread.
     */
    fun run(email: String?, password: String?, ship: String?, date8: String?, today8: String, saved: ShipSession?): ShipWifiResult {
        // Another account's saved sign-in is never used.
        val kept = saved?.takeIf { email == null || it.email.equals(email.trim(), ignoreCase = true) }

        var auth: RoyalAuth? = null
        var signIn = "not tried (no Royal account)"
        if (email != null && password != null) {
            last = null
            signIn = try {
                auth = RoyalClient(recording).login(email, password)
                "ok"
            } catch (e: RoyalException) {
                "failed (${last?.label ?: "no reply"})"
            }
        }

        var bookings = "not asked"
        var session: ShipSession? = null
        val signedIn = auth
        if (signedIn != null) {
            val (found, label) = lookUp(signedIn, ship, date8, today8)
            bookings = label
            // A new token with the ids from the lookup, or with the saved ids when the lookup didn't get through.
            val ids = found ?: kept?.takeIf { it.accountId == signedIn.accountId }
            if (ids != null) {
                session = ShipSession(email!!.trim(), signedIn.token, signedIn.accountId, ids.passengerId,
                    ids.reservationId, ids.shipCode, ids.date8, now())
            }
        }
        val fresh = session
        val use = fresh ?: kept
        val source = if (fresh != null) "new" else if (use != null) "saved" else "none"

        val on = if (use != null) sendOnHosts({ CalendarHosts.at(calendarRequest(use), it) }) else null
        val reply = on?.reply ?: send(HttpRequest("GET", CALENDAR_URL,
            linkedMapOf("Accept" to "application/json", "User-Agent" to RoyalClient.USER_AGENT), followRedirects = false))
        val (items, note) = if (use != null) count(reply) else null to null
        val hostNote = on?.let { (it.notes + "answered by ${CalendarHosts.label(it.url)}").takeIf { n -> n.size > 1 || it.url != CalendarHosts.API }?.joinToString("; ") }

        return ShipWifiResult(
            signIn = signIn,
            bookings = bookings,
            calendar = reply.label,
            calendarNote = listOfNotNull(
                note ?: redirectHost(reply)?.let { "redirected to $it" }
                    ?: if (use != null && reply.failure == null && reply.status == 401) refusedDetail(reply) else null,
                hostNote?.let { "hosts: $it" },
            ).joinToString(", ").ifEmpty { null },
            items = items,
            marker = word(reply.headers[MARKER_HEADER]),
            shipCode = word(reply.headers[SHIP_HEADER]),
            session = source,
            ageMs = use?.let { (now() - it.savedAtMs).coerceAtLeast(0) },
            expiresInMs = use?.let { s -> RoyalParse.expiresAtMs(s.token)?.let { it - now() } },
            keep = fresh,
        )
    }

    /** The booking's ids for the calendar query: one bookings request (and one profile request to tell two apart). */
    internal fun lookUp(auth: RoyalAuth, ship: String?, date8: String?, today8: String): Pair<ShipSession?, String> {
        val headers = linkedMapOf("AppKey" to RoyalClient.APPKEY, "Accept" to "application/json",
            "User-Agent" to RoyalClient.USER_AGENT).apply { putAll(auth.headers()) }
        val account = encodeUriComponent(auth.accountId)
        var reply = send(HttpRequest("GET",
            "${RoyalClient.API}/v1/profileBookings/enriched/$account?brand=R&includeCheckin=true", headers))
        // The enriched list is turned away (403) since 2026-12-10; the plain list still has the ids.
        if (reply.failure == null && reply.status == 403) {
            reply = send(HttpRequest("GET", "${RoyalClient.API}/v1/profileBookings/$account?brand=R", headers))
        }
        if (reply.failure != null || reply.status >= 400) return null to "failed (${reply.label})"
        val list = json(reply)?.get("payload").objOrEmpty()["profileBookings"].arrOrEmpty()
        fun text(b: JsonElement, key: String) = if (b[key].truthy()) b[key].jsString() else ""
        fun day(b: JsonElement) = text(b, "sailDate").replace("-", "")
        var match = list.filter { text(it, "shipCode") == ship && day(it) == date8 }
        if (match.isEmpty()) {
            val next = list.filter { day(it) >= today8 }.minByOrNull { day(it) }
            match = if (next == null) emptyList() else list.filter { day(it) == day(next) && text(it, "shipCode") == text(next, "shipCode") }
        }
        if (match.isEmpty()) return null to "no upcoming booking (${reply.label})"
        var booking = match[0]
        if (match.size > 1) {
            val profile = send(HttpRequest("GET", "${RoyalClient.API}/en/royal/web/v3/guestAccounts/$account", headers))
            if (profile.failure == null && profile.status < 400) {
                val me = RoyalParse.guestIdentity(json(profile)?.get("payload").objOrEmpty())
                booking = match.firstOrNull { RoyalParse.sailsOn(it, me) } ?: booking
            }
        }
        val passenger = text(booking, "passengerId")
        val reservation = text(booking, "bookingId")
        if (passenger.isEmpty() || reservation.isEmpty()) return null to "booking has no ids (${reply.label})"
        return ShipSession("", "", "", passenger, reservation, text(booking, "shipCode"), day(booking), 0) to "ok"
    }

    internal fun calendarRequest(s: ShipSession): HttpRequest = graphql(s, "MobileAppCalendarScheduledActivities", QUERY, obj {
        str("passengerId", s.passengerId)
        str("reservationId", s.reservationId)
        str("sailingId", s.shipCode + s.date8)
    })

    /** One GraphQL request to the Royal app's address, with the app's headers. [variables] are the operation's. */
    internal fun graphql(s: ShipSession, operation: String, query: String, variables: JsonObject, url: String = CALENDAR_URL): HttpRequest {
        val body = obj {
            str("operationName", operation)
            str("query", query)
            raw("variables", variables)
        }.toString()
        return HttpRequest("POST", url, linkedMapOf(
            "appKey" to RoyalClient.APPKEY, "brand" to "royal", "platform" to "mobile", "accept-language" to "en",
            "x-request-id" to requestId(), "Account-Id" to s.accountId, "vds-id" to s.accountId,
            "Access-Token" to s.token, "Authorization" to "bearer ${s.token}",
            "App-Version" to APP_VERSION, "Operating-System" to "Android",
            "Content-Type" to "application/json", "Accept" to "application/json", "User-Agent" to RoyalClient.USER_AGENT,
        ), body, followRedirects = false)
    }

    /** The number of calendar items, or why there is no number. Never any of the reply's text. */
    private fun count(reply: Sent): Pair<Int?, String?> {
        if (reply.failure != null || reply.status != 200) return null to null
        val root = json(reply) ?: return null to "the reply was not data"
        val orders = root["data"].objOrEmpty()["orders"].objOrEmpty()
        val items = orders["items"]
        if (items is JsonArray) return items.size to null
        word((orders["__typename"] as? JsonPrimitive)?.content)?.let { return null to it }
        return null to "no calendar in the reply"
    }

    private fun json(reply: Sent): JsonElement? = try {
        parseJson(reply.body) as? JsonObject
    } catch (e: Exception) {
        null
    }

    /**
     * What a refused reply looked like, for the log: its server's and challenge's short names and the error
     * code in its body, each only when it is a plain code. Never any text of the reply.
     */
    internal fun refusedDetail(reply: Sent): String {
        fun header(name: String) = reply.headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value
        val parts = ArrayList<String>()
        word(header("www-authenticate")?.trim()?.substringBefore(' '))?.let { parts += "challenge=$it" }
        word(header("server"))?.let { parts += "server=$it" }
        word(header(MARKER_HEADER))?.let { parts += "marker=$it" }
        val root = json(reply) as? JsonObject
        val err = ((root?.get("errors") as? JsonArray)?.firstOrNull() as? JsonObject)
        val code = listOf(err?.get("extensions").objOrEmpty()["code"], err?.get("code"), root?.get("code"), root?.get("error"))
            .firstNotNullOfOrNull { word((it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content) }
        code?.let { parts += "code=$it" }
        parts += "body ${reply.body.length} B"
        return parts.joinToString(", ")
    }

    /** A short code from a header or a schema name; anything else is dropped. */
    private fun word(value: String?): String? = value?.trim()?.takeIf { Regex("[A-Za-z0-9_-]{1,40}").matches(it) }

    private fun redirectHost(reply: Sent): String? = if (reply.status !in 300..399) null else
        runCatching { URI(reply.headers["location"] ?: "").host }.getOrNull()
}

/** The sign-in kept between ship Wi-Fi tests, with the booking ids the calendar query needs. */
class ShipSession(
    val email: String,
    internal val token: String,
    internal val accountId: String,
    internal val passengerId: String,
    internal val reservationId: String,
    internal val shipCode: String,
    internal val date8: String,
    val savedAtMs: Long,
) {
    /** For encrypted storage only. */
    fun encode(): String = obj {
        str("email", email); str("token", token); str("accountId", accountId); str("passengerId", passengerId)
        str("reservationId", reservationId); str("shipCode", shipCode); str("date8", date8)
        str("savedAt", savedAtMs.toString())
    }.toString()

    /** True when this sign-in is [email]'s, for this sailing, and has not run out at [nowMs]. */
    fun usableFor(email: String, ship: String, date8: String, nowMs: Long): Boolean =
        this.email.equals(email, ignoreCase = true) && shipCode == ship && this.date8 == date8 &&
            (RoyalParse.expiresAtMs(token)?.let { it > nowMs } ?: true)

    /** Minutes since this sign-in was saved. */
    fun ageMinutes(nowMs: Long): Long = (nowMs - savedAtMs).coerceAtLeast(0) / 60_000

    override fun toString(): String = "ShipSession(<private>)"

    companion object {
        fun decode(text: String?): ShipSession? = try {
            val o = parseJson(text ?: "") as JsonObject
            fun s(key: String) = (o[key] as JsonPrimitive).content
            ShipSession(s("email"), s("token"), s("accountId"), s("passengerId"), s("reservationId"),
                s("shipCode"), s("date8"), s("savedAt").toLong())
        } catch (e: Exception) {
            null
        }
    }
}

/** What one run found: addresses reached, statuses, counts and ages. No titles, times, venues, names or ids. */
data class ShipWifiResult(
    val signIn: String,
    val bookings: String,
    val calendar: String,
    val calendarNote: String?,
    val items: Int?,
    val marker: String?,
    val shipCode: String?,
    /** "new", "saved" or "none". */
    val session: String,
    val ageMs: Long?,
    val expiresInMs: Long?,
    /** The sign-in to keep for the next run; null leaves the saved one as it is. */
    val keep: ShipSession?,
) {
    val passed: Boolean get() = items != null

    private fun span(ms: Long): String {
        val min = ms / 60_000
        return when {
            min < 60 -> "${min}m"
            min < 48 * 60 -> "${min / 60}h${min % 60}m"
            else -> "${min / (24 * 60)}d${min / 60 % 24}h"
        }
    }

    private fun expiry(): String? = expiresInMs?.let { if (it >= 0) "expires in ${span(it)}" else "expired ${span(-it)} ago" }

    /** The lines on screen. */
    fun lines(): List<String> = listOf(
        if (passed) "PASS: the calendar answered with $items items." else "FAIL: no calendar.",
        "Sign-in (www.royalcaribbean.com): $signIn",
        "Bookings (aws-prd.api.rccl.com): $bookings",
        "Calendar (api.rccl.com, then aws-prd.api.rccl.com if refused): $calendar" + (calendarNote?.let { ", $it" } ?: ""),
        "Ship label: " + (marker?.let { it + (shipCode?.let { c -> " ($c)" } ?: "") } ?: "none"),
        "Sign-in used: " + when (session) {
            "new" -> "new" + (expiry()?.let { ", $it" } ?: "")
            "saved" -> "saved ${span(ageMs ?: 0)} ago" + (expiry()?.let { ", $it" } ?: "")
            else -> "none, so only the address was tried"
        },
    )

    /** One line for the app log (`shipwifi-test`). */
    fun logLine(): String = "signin: $signIn via www.royalcaribbean.com, bookings: $bookings, calendar: $calendar" +
        (calendarNote?.let { " ($it)" } ?: "") + ", marker=${marker ?: "none"}, ship=${shipCode ?: "none"}, " +
        "items=${items ?: "none"}, session=$session" + (ageMs?.let { ", session_age=${span(it)}" } ?: "") +
        (expiry()?.let { ", $it" } ?: "")
}
