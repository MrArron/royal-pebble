package io.github.mrarron.royalpebble.royal

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Ways to ask Royal's calendar that differ from the default request, found by [CalendarProbe] and, when one
 * works where the default is refused, locked in for the scheduled pulls. A variant has a stable [key]
 * (kept in the app's settings): `shape:*` changes the request, `host:*` the address, `net:*` the network the
 * request goes over, `signin:new` always signs in afresh instead of reusing one. Only `shape` and `host`
 * change the request itself ([apply]); the app handles `net` and `signin`.
 */
object CalendarVariants {
    class Variant(val key: String, val label: String, val apply: (HttpRequest) -> HttpRequest = { it })

    fun without(r: HttpRequest, vararg names: String): HttpRequest =
        HttpRequest(r.method, r.url, r.headers.filterKeys { k -> names.none { it.equals(k, true) } }, r.body, r.followRedirects)

    fun with(r: HttpRequest, name: String, value: String): HttpRequest =
        HttpRequest(r.method, r.url, without(r, name).headers + (name to value), r.body, r.followRedirects)

    /** The request shapes tried one at a time (CalendarProbe step 4). */
    val SHAPES: List<Variant> = listOf(
        Variant("shape:no-appkey", "no appKey header") { without(it, "appKey") },
        Variant("shape:appkey-caps", "AppKey spelled AppKey") { with(without(it, "appKey"), "AppKey", RoyalClient.APPKEY) },
        Variant("shape:no-ua", "no User-Agent") { without(it, "User-Agent") },
        Variant("shape:ua-okhttp", "User-Agent okhttp") { with(it, "User-Agent", "okhttp/4.12.0") },
        Variant("shape:token-only", "Access-Token only (no Authorization)") { without(it, "Authorization") },
        Variant("shape:bearer-only", "Authorization only (no Access-Token)") { without(it, "Access-Token") },
        Variant("shape:no-account-headers", "no Account-Id and vds-id") { without(it, "Account-Id", "vds-id") },
        Variant("shape:no-app-headers", "no app headers (App-Version, Operating-System, platform, brand)") {
            without(it, "App-Version", "Operating-System", "platform", "brand")
        },
        Variant("shape:ct-charset", "Content-Type with charset") { with(it, "Content-Type", "application/json; charset=utf-8") },
        Variant("shape:get", "GET with the query in the address") {
            val b = try { parseJson(it.body ?: "{}") as? JsonObject } catch (e: Exception) { null }
            fun q(k: String) = (b?.get(k) as? JsonPrimitive)?.content.orEmpty()
            HttpRequest("GET", it.url + "?operationName=" + encodeUriComponent(q("operationName")) + "&variables=" +
                encodeUriComponent(b?.get("variables")?.toString().orEmpty()) + "&query=" + encodeUriComponent(q("query")),
                without(it, "Content-Type").headers, null, false)
        },
    )

    val HOST_AWS = Variant("host:aws", "calendar on aws-prd.api.rccl.com") {
        HttpRequest(it.method, CalendarProbe.OTHER_HOST_CALENDAR, it.headers, it.body, it.followRedirects)
    }
    val NET_WIFI = Variant("net:wifi", "over Wi-Fi")
    val NET_CELLULAR = Variant("net:cellular", "over cellular")
    val SIGNIN_NEW = Variant("signin:new", "a brand-new sign-in for every pull")

    fun byKey(key: String?): Variant? = if (key == null) null else (SHAPES + HOST_AWS + NET_WIFI + NET_CELLULAR + SIGNIN_NEW).firstOrNull { it.key == key }
}
