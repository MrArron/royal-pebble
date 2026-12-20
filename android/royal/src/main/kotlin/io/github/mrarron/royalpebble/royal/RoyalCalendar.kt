package io.github.mrarron.royalpebble.royal

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** One entry of the guest's Royal calendar. [date] `YYYY-MM-DD` and [time] `HH:MM` are ship time; "" when Royal gives none. */
class PlannedItem(
    val title: String, val date: String, val time: String, val venue: String,
    /** Royal's id when this is one of the guest's reminders (a calendar note), "" for a booking. */
    val reminderId: String = "",
) {
    override fun toString(): String = "PlannedItem(<private>)"
}

/**
 * Reads the guest's own Royal calendar from the address the Royal app uses (api.rccl.com), the request the
 * Ship Wi-Fi test tries ([ShipWifiTest]). Read only: one query, no retries.
 */
class RoyalCalendar(transport: Transport, hosts: CalendarHosts.Store? = null, private val now: () -> Long = System::currentTimeMillis) {
    private val wire = ShipWifiTest(transport, now, hosts = hosts)

    class Read(
        /** The calendar, or null when it could not be read ([problem] says why: a status or a short reason). */
        val items: List<PlannedItem>?,
        val problem: String?,
        /** A new sign-in to keep for later; null leaves the saved one as it is. */
        val keep: ShipSession?,
        /** "new" or "saved": which sign-in was used. */
        val signIn: String,
        /** The sign-in the read used (to send the next request with), null when there was none. */
        val used: ShipSession? = null,
        /** What the reply looked like (counts and masked shapes, no text), for the log. */
        val shape: String = "",
        /** The address that answered ([CalendarHosts.API] or [CalendarHosts.AWS]); the writes go to the same one. */
        val hostUrl: String = CalendarHosts.API,
        /** Which addresses refused before this one answered, for the log ("" when the first answered). */
        val hostNote: String = "",
        /** Royal's own ship/shore label on the answer ("ship" or "shore"), "" when the reply has none. */
        val marker: String = "",
    )

    /**
     * The calendar of [ship] sailing on [date8] (`YYYYMMDD`). With [auth] (a sign-in just made) its token is used;
     * without it, [saved] is, when it is for this sailing and has not run out. The booking ids come from [saved]
     * when they fit, else from one bookings request.
     */
    fun read(auth: RoyalAuth?, email: String, ship: String, date8: String, saved: ShipSession?, withReminders: Boolean = false, variant: CalendarVariants.Variant? = null): Read {
        val kept = saved?.takeIf {
            it.email.equals(email.trim(), ignoreCase = true) && it.shipCode == ship && it.date8 == date8
        }
        var fresh: ShipSession? = null
        if (auth != null) {
            var ids = kept?.takeIf { it.accountId == auth.accountId }
            if (ids == null) {
                val (found, label) = wire.lookUp(auth, ship, date8, date8)
                ids = found?.takeIf { it.shipCode == ship && it.date8 == date8 }
                if (ids == null) {
                    return Read(null, if (found == null) "bookings $label" else "no booking for this sailing", null, "new")
                }
            }
            fresh = ShipSession(email.trim(), auth.token, auth.accountId, ids.passengerId, ids.reservationId, ship, date8, now())
        }
        val use = fresh ?: kept ?: return Read(null, "no sign-in, and none saved for this sailing", null, "saved")
        val source = if (fresh != null) "new" else "saved"
        if (fresh == null && RoyalParse.expiresAtMs(use.token)?.let { it <= now() } == true) {
            return Read(null, "the saved sign-in has run out", null, source)
        }
        // A locked-in host variant names its address; otherwise api.rccl.com and aws-prd.api.rccl.com are tried by turns.
        val fixed = if (variant?.key?.startsWith("host:") == true) variant.apply(wire.calendarRequest(use)).url else null
        val on = wire.sendOnHosts({ url ->
            val base = if (fixed != null) wire.calendarRequest(use) else CalendarHosts.at(wire.calendarRequest(use), url)
            variant?.apply?.invoke(base) ?: base
        }, only = fixed)
        val reply = on.reply
        val marker = reply.headers[ShipWifiTest.MARKER_HEADER].orEmpty().filter { it.isLetterOrDigit() }.take(12)
        val note = (on.notes + if (on.notes.isNotEmpty() || on.url != CalendarHosts.API) listOf("answered by " + CalendarHosts.label(on.url)) else emptyList()).joinToString("; ")
        if (reply.failure != null || reply.status != 200) {
            return Read(null, "calendar ${reply.label}" + (if (reply.status == 401) " (${wire.refusedDetail(reply)})" else "") +
                (if (on.notes.isNotEmpty()) " [hosts: ${on.notes.joinToString("; ")}; ${CalendarHosts.label(on.url)} ${reply.label}]" else ""),
                fresh, source, hostUrl = on.url, hostNote = note, marker = marker)
        }
        val items = parse(reply.body, withReminders) ?: return Read(null, "no calendar in the reply", fresh, source, hostUrl = on.url, hostNote = note, marker = marker)
        return Read(items, null, fresh, source, use, shape(reply.body), on.url, note, marker)
    }

    companion object {
        private val DATE_TIME = Regex("""(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}).*""")

        /**
         * The calendar query's items, or null when the reply holds no calendar. With [withReminders] the guest's
         * reminders follow, each with its [PlannedItem.reminderId].
         */
        fun parse(body: String, withReminders: Boolean = false): List<PlannedItem>? {
            val root = try { parseJson(body) as? JsonObject } catch (e: Exception) { null } ?: return null
            val items = root["data"].objOrEmpty()["orders"].objOrEmpty()["items"] as? JsonArray ?: return null
            val booked = items.map { item ->
                val product = item.objOrEmpty()["product"].objOrEmpty()
                // Royal writes ship time with a "Z" on the end; it is not converted.
                val at = DATE_TIME.matchEntire(text(item.objOrEmpty()["offering"].objOrEmpty()["dateTime"]))
                PlannedItem(
                    title = text(product["title"]),
                    date = at?.groupValues?.get(1) ?: "",
                    time = at?.groupValues?.get(2) ?: "",
                    venue = text(product["venue"].objOrEmpty()["title"]).ifEmpty { text(product["locationName"]) },
                )
            }
            if (!withReminders) return booked
            val rows = root["data"].objOrEmpty()["reminders"].objOrEmpty()["reminderItems"] as? JsonArray ?: return booked
            return booked + rows.mapNotNull { r ->
                val o = r.objOrEmpty()
                val id = text(o["reminderId"])
                if (id.isEmpty()) return@mapNotNull null
                val at = DATE_TIME.matchEntire(text(o["dateTime"]))
                PlannedItem(text(o["title"]), at?.groupValues?.get(1) ?: "", at?.groupValues?.get(2) ?: "", "", id)
            }
        }

        /** Digits become #, so a date's form shows and its value doesn't. */
        fun mask(value: String): String = value.replace(Regex("[0-9]"), "#").take(40)

        /** The reply's outline for the log: counts and masked dates, never a title, id or name. */
        fun shape(body: String): String {
            val root = try { parseJson(body) as? JsonObject } catch (e: Exception) { null } ?: return "not data"
            if (root["errors"] is JsonArray) return "errors in the reply"
            val data = root["data"].objOrEmpty()
            val orders = data["orders"].objOrEmpty()
            val rem = data["reminders"].objOrEmpty()
            val rows = rem["reminderItems"] as? JsonArray
            val first = rows?.firstOrNull().objOrEmpty()
            return "orders=" + ((orders["items"] as? JsonArray)?.size?.toString() ?: text(orders["__typename"]).ifEmpty { "absent" }) +
                " reminders=" + (rows?.let { "${it.size} " } ?: "") + text(rem["__typename"]).ifEmpty { "absent" } +
                (rows?.takeIf { it.isNotEmpty() }?.let { " reminder_dt=" + mask(text(first["dateTime"])) + " id_len=" + text(first["reminderId"]).length } ?: "")
        }

        private fun text(e: JsonElement?): String = (e as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim() ?: ""
    }
}
