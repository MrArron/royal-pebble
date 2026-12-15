package io.github.mrarron.royalpebble.royal

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * Settings > Ship Wi-Fi > Calendar probe: finds out why Royal's calendar address refuses a sign-in that
 * works for everything else, by asking in a few controlled ways. Read-only: it sends the same kind of
 * requests the calendar pull sends (one GraphQL read, one harmless GraphQL read, two REST reads), never
 * a write, two seconds apart, at most about 25 requests. Every line it logs holds statuses, timings,
 * header NAMES, the ship marker and sizes, never a body, a token, a cookie value or a name.
 *
 * Steps, in order (each line starts with its step):
 * `1 A/B` the calendar on each network the phone has; `2 reads` other reads with the same sign-in;
 * `4 shape` the calendar request changed one thing at a time; `5 sign-in` a brand-new sign-in, the calendar
 * on both Royal hosts; `6 net` DNS, TCP and TLS facts. Step 3 (what a reply looked like) is on every line.
 * Step 7 (the same call again every 5 minutes) is the app's, see CalendarProbeRepeat.
 */
class CalendarProbe(
    /** (label, transport) per network: the default first, then Wi-Fi and cellular when the phone has them. */
    private val networks: List<Pair<String, Transport>>,
    /** A brand-new sign-in (never a kept one), or null when it can't be made; [signInNote] says how it went. */
    private val login: () -> RoyalAuth?,
    private val facts: () -> List<String> = { NetFacts.collect("api.rccl.com") },
    private val now: () -> Long = System::currentTimeMillis,
    private val pause: (Long) -> Unit = { Thread.sleep(it) },
    private val requestId: () -> String = { java.util.UUID.randomUUID().toString() },
    private val log: (String) -> Unit,
) {
    companion object {
        const val GAP_MS = 2_000L
        /** Step 3's header-name hints that a bot-protection layer answered. */
        val BOT_HINTS = listOf("akamai", "x-px", "datadome", "cf-ray", "x-iinfo", "x-cdn", "x-amzn-waf", "x-sucuri", "incap")
        val PATHS = listOf(
            "https://api.rccl.com/en/royal/mobile/v1/ships/{ship}/sailDate/{date8}/id/{acct}/bookmarks",
            "${RoyalClient.COMMERCE}/v1/ships/{ship}/sailDate/{date8}/id/{acct}/bookmarks",
        )
        const val OTHER_HOST_CALENDAR = "https://aws-prd.api.rccl.com/en/royal/mobile/graphql"
    }

    private val lines = ArrayList<String>()
    private fun out(text: String) { lines += text; log(text) }

    private fun wire(t: Transport) = ShipWifiTest(t, now, requestId)

    /** A reply as one line: status, time, header names, bot-protection hints, ship marker, shape of the body. */
    internal fun describe(label: String, reply: ShipWifiTest.Sent, ms: Long): String {
        if (reply.failure != null) return "$label: ${reply.failure} after $ms ms"
        val names = reply.headers.keys.map { it.lowercase() }.sorted()
        val bot = names.filter { n -> BOT_HINTS.any { it in n } }
        val body = reply.body
        val root = try { parseJson(body) } catch (e: Exception) { null }
        val shape = when {
            root is JsonObject -> "json[" + root.keys.sorted().take(6).joinToString(",") + "]" + errorCode(root)?.let { " code=$it" }.orEmpty()
            body.isEmpty() -> "empty"
            body.trimStart().startsWith("<") -> "html" + listOf("captcha", "challenge", "access denied", "akamai", "blocked")
                .filter { it in body.lowercase() }.let { if (it.isEmpty()) "" else it.joinToString(",", "[", "]") }
            else -> "text"
        }
        fun hv(n: String) = reply.headers.entries.firstOrNull { it.key.equals(n, true) }?.value?.trim()?.takeIf { Regex("[A-Za-z0-9_.-]{1,40}").matches(it) }
        val loc = if (reply.status in 300..399) ", redirect to ${runCatching { java.net.URI(reply.headers["location"] ?: "").host }.getOrNull()}" else ""
        return "$label: HTTP ${reply.status} in $ms ms, headers[${names.take(30).joinToString(",")}], bot[${bot.joinToString(",")}], " +
            "marker=${hv(ShipWifiTest.MARKER_HEADER) ?: "none"} ship=${hv(ShipWifiTest.SHIP_HEADER) ?: "none"}, body ${body.length} B $shape$loc"
    }

    private fun errorCode(root: JsonObject): String? {
        val err = (root["errors"] as? JsonArray)?.firstOrNull() as? JsonObject
        return listOf(err?.get("extensions").let { (it as? JsonObject)?.get("code") }, err?.get("code"), root["code"], root["error"])
            .firstNotNullOfOrNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content?.takeIf { c -> Regex("[A-Za-z0-9_-]{1,40}").matches(c) } }
    }

    /** What worked where the default request was refused: the variation's key and a label (for the banner and the log). */
    class Found(val key: String, val label: String)
    private val found = ArrayList<Found>()
    private var baselineRefused = false

    /** Sends one probe request; true when the reply holds a calendar. [variant] names a variation to record when it works. */
    private fun send(t: Transport, label: String, request: HttpRequest, variant: CalendarVariants.Variant? = null): Boolean {
        val w = wire(t)
        val t0 = now()
        val reply = w.send(request)
        val ok = reply.failure == null && reply.status == 200 && RoyalCalendar.parse(reply.body) != null
        out(describe(label, reply, now() - t0) + if (variant != null && ok && baselineRefused) "  <<< WORKED where the normal request is refused" else "")
        if (variant != null && ok && baselineRefused && found.none { it.key == variant.key }) {
            found += Found(variant.key, variant.label)
            out("FOUND ${variant.key}: ${variant.label}")
        }
        pause(GAP_MS)
        return ok
    }

    /** One calendar request on the default network (the repeat in step 7): true when it worked, and the line to log. */
    fun once(label: String, session: ShipSession, variant: CalendarVariants.Variant? = null): Pair<Boolean, String> {
        val w = wire(networks.first().second)
        val t0 = now()
        val req = w.calendarRequest(session).let { variant?.apply?.invoke(it) ?: it }
        val reply = w.send(req)
        val ok = reply.failure == null && reply.status == 200 && RoyalCalendar.parse(reply.body) != null
        return ok to describe(label, reply, now() - t0)
    }

    /** The variations that worked where the normal request was refused (after [run]). */
    fun worked(): List<Found> = found

    /** Runs every step with [session] (the sign-in to ask with; step 5 makes its own). Returns the lines for the screen. */
    fun run(saved: ShipSession?, email: String, ship: String, date8: String, today8: String): List<String> {
        val base = networks.first().second
        var session = saved
        if (session == null) {
            // Nothing saved to ask with: sign in once for steps 1 to 4 (step 5 signs in again, on purpose).
            val auth = try { login() } catch (e: Exception) { null }
            val ids = auth?.let { wire(base).lookUp(it, ship, date8, today8).first }
            if (auth != null && ids != null) session = ShipSession(email, auth.token, auth.accountId, ids.passengerId, ids.reservationId, ship, date8, now())
            out("0 start: no saved sign-in; ${if (session != null) "signed in now to ask with" else "signing in or the bookings lookup failed, so steps 1 to 4 can't run"}")
        } else {
            out("0 start: asking with the saved sign-in, ${(now() - session.savedAtMs) / 60_000} min old" +
                (RoyalParse.expiresAtMs(session.token)?.let { ", ${(it - now()) / 60_000} min left" } ?: ""))
        }
        // 1. A/B on each network, back to back.
        if (session != null) {
            out("1 A/B: networks to try: ${networks.joinToString(",") { it.first }}")
            val w0 = wire(base)
            val base0 = send(base, "1 A/B net=${networks.first().first} calendar", w0.calendarRequest(session))
            baselineRefused = !base0
            networks.drop(1).forEach { (label, t) ->
                send(t, "1 A/B net=$label calendar", w0.calendarRequest(session),
                    CalendarVariants.byKey("net:$label"))
            }
            // 2. Other reads with the same sign-in.
            out("2 reads: other api.rccl.com reads with the same sign-in")
            send(base, "2 reads graphql __typename", w0.graphql(session, "ProbeTypename", "query ProbeTypename { __typename }", JsonObject(emptyMap())))
            val headers = linkedMapOf("AppKey" to RoyalClient.APPKEY, "Accept" to "application/json", "User-Agent" to RoyalClient.USER_AGENT,
                "Access-Token" to session.token, "account-id" to session.accountId, "vds-id" to session.accountId)
            PATHS.forEachIndexed { i, tpl ->
                val url = tpl.replace("{ship}", ship).replace("{date8}", date8).replace("{acct}", encodeUriComponent(session.accountId))
                send(base, "2 reads rest-bookmarks#${i + 1} (${url.substringAfter("://").substringBefore('/')})", HttpRequest("GET", url, headers, followRedirects = false))
            }
            // 4. The calendar request changed one thing at a time.
            out("4 shape: the calendar request with one change at a time (the first is the unchanged request)")
            val calendar = w0.calendarRequest(session)
            CalendarVariants.SHAPES.forEach { v -> send(base, "4 shape ${v.label}", v.apply(calendar), v) }
        }
        // 5. A brand-new sign-in, the calendar on both Royal hosts.
        out("5 sign-in: a brand-new sign-in, then the calendar on both hosts")
        val t0 = now()
        val auth = try { login() } catch (e: Exception) { null }
        out("5 sign-in new sign-in via www.royalcaribbean.com: ${if (auth != null) "ok" else "failed"} in ${now() - t0} ms" +
            (auth?.expiresAtMs?.let { ", expires in ${(it - now()) / 60_000} min" } ?: ""))
        if (auth != null) {
            val w = wire(base)
            val (found, label) = w.lookUp(auth, ship, date8, today8)
            val ids = found ?: session
            out("5 sign-in bookings (aws-prd.api.rccl.com): $label")
            if (ids != null) {
                val fresh = ShipSession(email, auth.token, auth.accountId, ids.passengerId, ids.reservationId, ship, date8, now())
                val req = w.calendarRequest(fresh)
                // The unchanged request with a new token: if the saved one was refused, that shows the old token was the trouble.
                val freshOk = send(base, "5 sign-in new token, calendar on api.rccl.com", req, CalendarVariants.SIGNIN_NEW)
                if (!freshOk) baselineRefused = true   // even a new token is refused on the usual host
                send(base, "5 sign-in new token, calendar on aws-prd.api.rccl.com", CalendarVariants.HOST_AWS.apply(req),
                    CalendarVariants.HOST_AWS.takeIf { !freshOk })
            }
        }
        // 6. Network facts.
        out("6 net: facts about the connection to api.rccl.com")
        facts().forEach { out("6 net $it") }
        return lines
    }
}

/** DNS, TCP and TLS facts about one host, with short timeouts. No personal data: the host's public addresses and certificate. */
object NetFacts {
    fun collect(host: String, timeoutMs: Int = 8_000): List<String> {
        val out = ArrayList<String>()
        val t0 = System.currentTimeMillis()
        val addrs = try { InetAddress.getAllByName(host) } catch (e: Exception) {
            return listOf("dns $host: failed (${e.javaClass.simpleName}) after ${System.currentTimeMillis() - t0} ms")
        }
        out += "dns $host: ${addrs.take(4).joinToString(",") { it.hostAddress ?: "?" }}${if (addrs.size > 4) " (+${addrs.size - 4})" else ""} in ${System.currentTimeMillis() - t0} ms"
        try {
            Socket().use { s ->
                val t1 = System.currentTimeMillis()
                s.connect(InetSocketAddress(addrs[0], 443), timeoutMs)
                out += "tcp 443: connected in ${System.currentTimeMillis() - t1} ms"
                val t2 = System.currentTimeMillis()
                ((SSLSocketFactory.getDefault() as SSLSocketFactory).createSocket(s, host, 443, false) as SSLSocket).use { ssl ->
                    ssl.soTimeout = timeoutMs
                    ssl.startHandshake()
                    val cert = ssl.session.peerCertificates.firstOrNull() as? java.security.cert.X509Certificate
                    val issuer = cert?.issuerX500Principal?.name?.substringAfter("CN=", "")?.substringBefore(',')?.take(40)
                    out += "tls: ${ssl.session.protocol} ${ssl.session.cipherSuite} handshake ${System.currentTimeMillis() - t2} ms, issuer ${issuer ?: "?"}"
                }
            }
        } catch (e: Exception) {
            out += "tcp/tls: failed (${e.javaClass.simpleName})"
        }
        return out
    }
}
