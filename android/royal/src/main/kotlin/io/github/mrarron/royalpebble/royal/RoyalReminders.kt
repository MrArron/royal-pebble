package io.github.mrarron.royalpebble.royal

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** A reminder as Royal lists it. [dateTime] is the ship time Royal reports ("" when none). */
class ReminderRow(val id: String, val dateTime: String, val title: String)

/**
 * The two writes two-way stars make, and only these: add a personal reminder to the guest's Royal calendar,
 * and delete a reminder this app added. They are the Royal app's own add and delete reminder requests (api.rccl.com).
 * A reminder is a calendar note; it never touches a booking. One request each, no retries.
 *
 * Royal answers with the whole list of reminders, so a new reminder's id is the one not seen before.
 */
class RoyalReminders(transport: Transport, private val session: ShipSession, now: () -> Long = System::currentTimeMillis,
                     /** The calendar address that answered the read ([CalendarHosts]); the writes go to the same one. */
                     url: String = CalendarHosts.API) {
    /** The address the next write goes to; moves to the other one when this one refuses a write (see [send]). */
    private var url: String = url
    private val wire = ShipWifiTest(transport, now)

    /** [rows] is the reminder list after the request, or null with a short [problem] (a status or a code, never Royal's text). */
    class Reply(val rows: List<ReminderRow>?, val problem: String?, val shape: String = "")

    companion object {
        /** Royal's reminder titles hold 35 characters at most. */
        const val TITLE_MAX = 35

        const val ADD = "mutation MobileAppCalendarAddReminder(\$reservationId: String!, \$sailingId: SailingIdScalar!, " +
            "\$time: String!, \$dayNumber: Int!, \$title: String!, \$description: String!) { addReminder(sailingId: \$sailingId, " +
            "reservationId: \$reservationId, time: \$time, dayNumber: \$dayNumber, title: \$title, description: \$description) " +
            "{ __typename ... on RemindersExceptions { exceptions { exceptionType code } } " +
            "... on RemindersResultSuccess { reminderItems { reminderId dateTime dayNumber title } } } }"

        const val DELETE = "mutation MobileAppCalendarDeleteReminder(\$reservationId: String!, \$sailingId: SailingIdScalar!, " +
            "\$time: String!, \$dayNumber: Int!, \$title: String!, \$description: String!, \$reminderId: String!) " +
            "{ deleteReminder(sailingId: \$sailingId, reservationId: \$reservationId, time: \$time, dayNumber: \$dayNumber, " +
            "title: \$title, description: \$description, reminderId: \$reminderId) " +
            "{ __typename ... on RemindersResultSuccess { reminderItems { reminderId dateTime dayNumber title } } " +
            "... on RemindersExceptions { exceptions { exceptionType code } } } }"

        /** "19:30" as Royal's time picker writes it: "7:30 pm". */
        fun clock(hhmm: String): String? {
            val m = Regex("""(\d{1,2}):(\d{2})""").matchEntire(hhmm) ?: return null
            val h = m.groupValues[1].toInt()
            if (h > 23) return null
            val h12 = if (h % 12 == 0) 12 else h % 12
            return "$h12:${m.groupValues[2]} " + if (h < 12) "am" else "pm"
        }

        private val WORD = Regex("[A-Za-z0-9_.-]{1,40}")

        internal fun parse(body: String, operation: String): Reply {
            val root = try { parseJson(body) as? JsonObject } catch (e: Exception) { null } ?: return Reply(null, "reply was not data")
            if (root["errors"] is JsonArray) return Reply(null, "errors in the reply")
            val result = root["data"].objOrEmpty()[operation].objOrEmpty()
            val rows = result["reminderItems"] as? JsonArray
            val type = text(result["__typename"]).takeIf { WORD.matches(it) } ?: "none"
            if (rows != null) {
                val parsed = rows.map { r ->
                    val o = r.objOrEmpty()
                    ReminderRow(text(o["reminderId"]), text(o["dateTime"]), text(o["title"]))
                }
                val first = parsed.firstOrNull()
                return Reply(parsed, null, "type=$type items=${parsed.size}" +
                    (first?.let { " dt=${RoyalCalendar.mask(it.dateTime)} id_len=${it.id.length}" } ?: ""))
            }
            val ex = ((result["exceptions"] as? JsonArray)?.firstOrNull()).objOrEmpty()
            val code = listOf("exceptionType", "code").mapNotNull { text(ex[it]).takeIf { t -> WORD.matches(t) } }.joinToString("/")
            return Reply(null, if (code.isNotEmpty()) "refused: $code" else "no reminders in the reply", "type=$type")
        }

        private fun text(e: JsonElement?): String = (e as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim() ?: ""
    }

    private fun vars(extra: ObjBuilder.() -> Unit): JsonObject = obj {
        str("reservationId", session.reservationId)
        str("sailingId", session.shipCode + session.date8)
        extra()
    }

    /**
     * One write. A 401 or 403 is Royal's front door refusing the request before anything runs, so nothing was
     * written; then the other calendar address is asked once (api.rccl.com refuses some phones that
     * aws-prd.api.rccl.com answers). Any other answer is final: a write is never sent twice to the same address.
     * The reply's [Reply.shape] and [Reply.problem] name the address, for the log.
     */
    private fun send(operation: String, query: String, variables: JsonObject, name: String): Reply {
        var reply = wire.send(wire.graphql(session, operation, query, variables, url))
        var note = ""
        if (reply.failure == null && CalendarHosts.refused(reply.status)) {
            val other = if (url == CalendarHosts.AWS) CalendarHosts.API else CalendarHosts.AWS
            note = "${CalendarHosts.label(url)} ${reply.label}, then "
            url = other
            reply = wire.send(wire.graphql(session, operation, query, variables, url))
        }
        val host = "host=${CalendarHosts.label(url)}"
        if (reply.failure != null || reply.status != 200) {
            val detail = if (reply.failure == null) " (${wire.refusedDetail(reply)})" else ""
            return Reply(null, "$note${reply.label} on ${CalendarHosts.label(url)}$detail", host)
        }
        val parsed = parse(reply.body, name)
        return Reply(parsed.rows, parsed.problem?.let { note + it }, (if (note.isEmpty()) host else "$host after ${note.removeSuffix(", then ")}") + " " + parsed.shape)
    }

    /** Adds a reminder at [time] (see [clock]) on cruise day [dayNumber] (1 is the sail date). */
    fun add(time: String, dayNumber: Int, title: String, description: String): Reply =
        send("MobileAppCalendarAddReminder", ADD, vars {
            str("time", time); num("dayNumber", dayNumber); str("title", title.take(TITLE_MAX)); str("description", description)
        }, "addReminder")

    /** Deletes the reminder [id]; Royal wants the details it was added with. */
    fun delete(id: String, time: String, dayNumber: Int, title: String, description: String): Reply =
        send("MobileAppCalendarDeleteReminder", DELETE, vars {
            str("time", time); num("dayNumber", dayNumber); str("title", title.take(TITLE_MAX)); str("description", description)
            str("reminderId", id)
        }, "deleteReminder")
}
