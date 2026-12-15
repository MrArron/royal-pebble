package io.github.mrarron.royalpebble.alerts

import io.github.mrarron.royalpebble.settings.CruiseData
import io.github.mrarron.royalpebble.settings.isHhmm
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/**
 * Moved and cancelled events, found after a Royal download, for the phone and watch alerts
 * (docs/DESIGN.md §12). Two sources:
 *
 * - the star reconciler's own list (a starred event Royal moved, dropped or can't place), and
 * - the guest's timed bookings (shows, classes, dining, excursions): a booking that is gone from the new
 *   list, or that came back at another day or time, with the same title.
 *
 * Royal hides a booked slot from the schedule listing, so a booked show that moves is a booking change,
 * not a star change; that is why the bookings are compared on their own.
 */
object ScheduleChanges {
    const val MOVED = 0
    const val CANCELLED = 1
    const val CHECK = 2
    private const val NO_TIME = -1
    private const val DAY_START = 240

    data class Change(
        val kind: Int,
        val title: String,
        val date: String,
        val time: String,
        /** Where it moved to (MOVED only). */
        val toDate: String = "",
        val toTime: String = "",
        val venue: String = "",
        val oldVenue: String = "",
        /** "star" or "booking", for the log. */
        val source: String = "booking",
    ) {
        /** What makes one change the same as another when alerting twice for it would be noise. */
        val key: String get() = "$kind|${CruiseData.titleKey(title)}|$date $time|$toDate $toTime"
        override fun toString(): String = "Change(<private>)"
    }

    class BookingDiff(val changes: List<Change>, /** Why nothing could be compared, or null. */ val note: String?)

    private class Order(val title: String, val date: String, val time: String) {
        val tkey = CruiseData.titleKey(title)
        fun same(o: Order) = tkey == o.tkey && date == o.date && time == o.time
        fun at(): LocalDateTime? = runCatching { LocalDateTime.parse("${date}T$time") }.getOrNull()
    }

    private val DATE = Regex("""\d{4}-\d{2}-\d{2}""")

    private fun timedOrders(bundle: JsonObject?): List<Order>? {
        val mine = bundle?.get("mine") as? JsonObject ?: return null
        val orders = mine["orders"] as? JsonArray ?: return null
        return orders.mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val title = text(o["title"])
            val date = text(o["date"])
            val time = text(o["time"])
            if (title.isEmpty() || !DATE.matches(date) || !isHhmm(time)) null else Order(title, date, time)
        }
    }

    /**
     * Bookings in [before] that the sailing's [after] no longer has at the same time, still to come at
     * [now] (the phone's clock; a booking already past can leave the list for good reasons). A change
     * is [MOVED] when a booking with the same title is new in [after], else [CANCELLED]. Nothing is
     * reported when either side has no booking list, or the new list is empty while the old one wasn't
     * (a partial download looks like that).
     */
    fun bookings(before: JsonObject?, after: JsonObject?, now: LocalDateTime): BookingDiff {
        if (before == null || after == null) return BookingDiff(emptyList(), "no earlier copy to compare")
        val was = timedOrders(before) ?: return BookingDiff(emptyList(), "no earlier booking list")
        val mineAfter = after["mine"] as? JsonObject
        if (mineAfter == null || mineAfter["ordersError"] != null) return BookingDiff(emptyList(), "bookings did not download")
        val nowOrders = timedOrders(after) ?: return BookingDiff(emptyList(), "bookings did not download")
        if (was.isNotEmpty() && nowOrders.isEmpty()) return BookingDiff(emptyList(), "the new booking list is empty, ignored")
        val pool = nowOrders.toMutableList()
        val gone = ArrayList<Order>()
        for (o in was) {
            val i = pool.indexOfFirst { it.same(o) }
            if (i >= 0) pool.removeAt(i) else gone += o
        }
        // What is left in the pool is new. A booking that vanished and came back at another time moved.
        val fresh = pool.toMutableList()
        val changes = ArrayList<Change>()
        for (o in gone.sortedWith(compareBy({ it.date }, { it.time }))) {
            val at = o.at() ?: continue
            if (at.isBefore(now)) continue
            val to = fresh.filter { it.tkey == o.tkey }.minByOrNull { Math.abs(ChronoUnit.MINUTES.between(at, it.at() ?: at)) }
            if (to != null) {
                fresh.remove(to)
                changes += Change(MOVED, o.title, o.date, o.time, to.date, to.time)
            } else {
                changes += Change(CANCELLED, o.title, o.date, o.time)
            }
        }
        return BookingDiff(changes, null)
    }

    /** The star reconciler's change list (slice.js `changes`): moved, check and cancelled starred events. */
    fun fromStarChanges(list: List<JsonElement>): List<Change> = list.mapNotNull { e ->
        val o = e as? JsonObject ?: return@mapNotNull null
        val kind = when (text(o["kind"])) { "moved" -> MOVED; "cancelled" -> CANCELLED; "check" -> CHECK; else -> return@mapNotNull null }
        val to = o["to"] as? JsonObject
        val venue = text(o["venue"])
        Change(
            kind, text(o["title"]), text(o["date"]), text(o["time"]),
            to?.let { text(it["date"]) } ?: "", to?.let { text(it["time"]) } ?: "",
            venue = if (kind == MOVED) text(to?.get("venue")).ifEmpty { venue } else venue,
            oldVenue = if (kind == MOVED && text(to?.get("venue")).let { it.isNotEmpty() && it != venue }) venue else "",
            source = "star",
        )
    }

    /**
     * Both lists as one: a change the stars and the bookings both found (the same title and old time)
     * counts once, the star's, since it carries a venue.
     */
    fun merge(stars: List<Change>, bookings: List<Change>): List<Change> {
        fun id(c: Change) = CruiseData.titleKey(c.title) + "|" + c.date + " " + c.time
        val seen = stars.mapTo(HashSet()) { id(it) }
        return stars + bookings.filter { id(it) !in seen }
    }

    /** Cruise minutes of a date and time (the watch's time model: 04:00 starts a day), or -1 without a time. */
    fun cruiseMinutes(sailDate: String, date: String, time: String): Int {
        if (!isHhmm(time) || !DATE.matches(date) || !DATE.matches(sailDate)) return NO_TIME
        val days = ChronoUnit.DAYS.between(LocalDate.parse(sailDate), LocalDate.parse(date)).toInt()
        val tod = time.substring(0, 2).toInt() * 60 + time.substring(3, 5).toInt()
        return days * 1440 + (if (tod < DAY_START) tod + 1440 else tod)
    }

    /** The watch's notice for a change (kinds 0 moved, 1 cancelled, 2 check): the same bytes as pack.js packNotices. */
    fun notice(c: Change, sailDate: String): BookingNotice {
        val from = cruiseMinutes(sailDate, c.date, c.time)
        return when (c.kind) {
            MOVED -> BookingNotice(MOVED, c.title, c.venue, c.oldVenue, from, cruiseMinutes(sailDate, c.toDate, c.toTime))
            else -> BookingNotice(c.kind, c.title, c.venue, "", from, from)
        }
    }

    private val DAYS = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

    /** "Thu Dec 17 at 7:00 PM". */
    fun when_(date: String, time: String): String {
        val d = runCatching { LocalDate.parse(date) }.getOrNull() ?: return time
        val head = "${DAYS[d.dayOfWeek.value - 1]} ${NoticeEncoder.shortDate(d)}"
        if (!isHhmm(time)) return head
        val h = time.substring(0, 2).toInt()
        return "$head at ${if (h % 12 == 0) 12 else h % 12}:${time.substring(3, 5)} ${if (h < 12) "AM" else "PM"}"
    }

    fun phoneTitle(c: Change): String = when (c.kind) {
        MOVED -> "Moved: ${c.title}"
        CHECK -> "Check the times: ${c.title}"
        else -> "Cancelled: ${c.title}"
    }

    fun phoneText(c: Change): String = when (c.kind) {
        MOVED -> "Was ${when_(c.date, c.time)}, now ${when_(c.toDate, c.toTime)}."
        CHECK -> "Several new times match ${when_(c.date, c.time)}. Star the one you want again."
        else -> "It was ${when_(c.date, c.time)}. Royal no longer lists it" +
            if (c.source == "star") "; the star was removed." else "; it is gone from your bookings."
    }

    /** One line for the test log: counts and kinds only, never a title. */
    fun logText(changes: List<Change>): String =
        "${changes.count { it.kind == MOVED }} moved, ${changes.count { it.kind == CANCELLED }} cancelled, ${changes.count { it.kind == CHECK }} to check " +
            "(${changes.count { it.source == "star" }} starred, ${changes.count { it.source == "booking" }} booked)"

    private fun text(e: JsonElement?): String = (e as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim() ?: ""
}
