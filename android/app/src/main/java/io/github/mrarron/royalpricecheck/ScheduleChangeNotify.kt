package io.github.mrarron.royalpricecheck

import android.content.Context
import io.github.mrarron.royalpebble.alerts.BookingNotice
import io.github.mrarron.royalpebble.alerts.NoticeEncoder
import io.github.mrarron.royalpebble.alerts.ScheduleAlert
import io.github.mrarron.royalpebble.alerts.ScheduleChanges
import io.github.mrarron.royalpricecheck.watch.WatchHost
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDateTime

/**
 * The "moved" and "cancelled" alerts: after a download of the sailing (pull down, Trip's Download, the
 * background refresh, Ship Wi-Fi mode's hourly refresh), an event Royal moved or dropped that you starred
 * or booked gets one phone notification (with Mute) and one watch notice (the watch's own MOVED and
 * CANCELLED screens). Follows the alert hours and Watch alerts like every other alert
 * ([AlertDelivery.deliver]); the watch's copy waits here until the watch confirms it.
 * What is compared is in [ScheduleChanges]. Log lines (kind `changes`):
 *
 * - `changes  after pull to refresh: 1 moved, 0 cancelled, 0 to check (0 starred, 1 booked); 1 new, 0 already alerted`
 * - `changes  after at-sea refresh: nothing moved or cancelled (bookings compared: 12 before, 12 after)`
 * - `changes  after pull to refresh: bookings not compared: the new booking list is empty, ignored`
 */
object ScheduleChangeNotify {
    private fun sp(c: Context) = c.getSharedPreferences("schedule_changes", Context.MODE_PRIVATE)

    private const val MAX_SEEN = 80

    /**
     * Compares the sailing before and after a download and alerts for what is new. [starChanges] are the
     * star reconciler's list for the shown sailing (empty for a sailing kept in the background).
     * Never throws a problem into the download: the caller wraps it.
     */
    fun afterDownload(
        c: Context, why: String, shipCode: String, shipName: String, sailDate: String,
        before: JsonObject?, after: JsonObject?, starChanges: List<JsonElement>, now: LocalDateTime = LocalDateTime.now(),
    ) {
        if (before == null) {
            WatchHost.logApp(c, "changes", "after $why: first copy of this sailing, nothing to compare")
            return
        }
        val diff = ScheduleChanges.bookings(before, after, now)
        val changes = ScheduleChanges.merge(ScheduleChanges.fromStarChanges(starChanges), diff.changes)
        val seen = sp(c).getStringSet("seen|$shipCode|$sailDate", emptySet()).orEmpty()
        val fresh = changes.filter { it.key !in seen }
        val note = diff.note?.let { "; bookings not compared: $it" } ?: ""
        if (changes.isEmpty()) {
            WatchHost.logApp(c, "changes", "after $why: nothing moved or cancelled$note")
            return
        }
        WatchHost.logApp(c, "changes", "after $why: ${ScheduleChanges.logText(changes)}; ${fresh.size} new, ${changes.size - fresh.size} already alerted$note")
        if (fresh.isEmpty()) return
        val keep = (seen + fresh.map { it.key }).toList().takeLast(MAX_SEEN).toSet()
        sp(c).edit().putStringSet("seen|$shipCode|$sailDate", keep).apply()

        val muteKey = "changes|$shipCode|$sailDate"
        val sailing = ScheduleAlert.sailingName(shipName, sailDate)
        val muted = muteKey in Prefs.mutedKeys(c)
        if (!muted && Prefs.watchAlerts(c)) addPending(c, muteKey, fresh.take(8).map { ScheduleChanges.notice(it, sailDate) })
        val phone = fresh.map {
            PhoneNotice(Notifier.CH_SCHEDULE, PhoneNotice.idFor("$muteKey|${it.key}"), ScheduleChanges.phoneTitle(it), ScheduleChanges.phoneText(it),
                muteKey, "Schedule changes for $sailing", "schedule")
        }
        if (muted) WatchHost.logApp(c, "changes", "muted: ${fresh.size} not sent") else AlertDelivery.deliver(c, phone)
    }

    private fun addPending(c: Context, muteKey: String, notices: List<BookingNotice>) {
        val all = pending(c).toMutableList()
        notices.forEach { n -> all += JSONObject().put("mute", muteKey).put("kind", n.kind).put("title", n.title)
            .put("first", n.first).put("second", n.second).put("from", n.from).put("to", n.to) }
        sp(c).edit().putString("pending", JSONArray(all.takeLast(8)).toString()).apply()
    }

    private fun pending(c: Context): List<JSONObject> = runCatching {
        val a = JSONArray(sp(c).getString("pending", "[]"))
        (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    }.getOrDefault(emptyList())

    private fun clearPending(c: Context) = sp(c).edit().remove("pending").apply()

    /** Sends the waiting watch notices, if any, in one message. Blocks; returns a log line or null when nothing waits. */
    fun sendPendingWatch(c: Context): String? {
        val list = pending(c)
        if (list.isEmpty()) return null
        if (!Prefs.watchAlerts(c)) { clearPending(c); return null }
        val muted = Prefs.mutedKeys(c)
        val live = list.filter { it.optString("mute") !in muted }
        if (live.isEmpty()) { clearPending(c); return "Change watch alert: muted" }
        val sender = WatchAlertBridge.senderFactory?.invoke(c) ?: return "Change watch alert: no watch link in this build"
        val notices = live.map { BookingNotice(it.optInt("kind"), it.optString("title"), it.optString("first"), it.optString("second"), it.optInt("from", -1), it.optInt("to", -1)) }
        return runCatching {
            val r = sender.sendNotices(notices.size, NoticeEncoder.pack(notices))
            if (r.delivered) clearPending(c)
            "Change watch alert (${notices.size}): ${r.detail}" + if (r.delivered) "" else " (waits for the next check)"
        }.getOrElse { "Change watch alert failed: ${it::class.java.simpleName}" }
    }
}
