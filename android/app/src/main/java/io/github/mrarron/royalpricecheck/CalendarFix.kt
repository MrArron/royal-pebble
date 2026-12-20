package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import io.github.mrarron.royalpebble.royal.CalendarVariants
import io.github.mrarron.royalpricecheck.watch.WatchHost
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the calendar probe found, and the choice to lock it in. When the probe gets a calendar answer from some
 * variation (a changed request, the other host, the other network, a new sign-in each time) where the normal
 * request is refused, it is kept here as *found*; Settings > Ship Wi-Fi shows it with Lock in these settings.
 * Locked in, the calendar pulls ask that way ([CalendarSync.fetch]); if the locked-in way is refused later while
 * the default works, it goes back to the default on its own and says so. Reset to default clears it by hand.
 * Log lines (kind `calendar-fix`) say every change. Read-only toward Royal throughout.
 */
object CalendarFix {
    private fun sp(c: Context) = c.getSharedPreferences("calendar_fix", Context.MODE_PRIVATE)
    private const val NOTE_ID = 0x7C0001

    class Found(val key: String, val label: String)

    fun found(c: Context): List<Found> = runCatching {
        val a = JSONArray(sp(c).getString("found", "[]"))
        (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let { o -> Found(o.optString("key"), o.optString("label")) } }
    }.getOrDefault(emptyList())

    fun setFound(c: Context, list: List<Found>) {
        sp(c).edit().putString("found", JSONArray(list.map { JSONObject().put("key", it.key).put("label", it.label) }).toString())
            .putLong("found_at", System.currentTimeMillis()).apply()
    }

    fun locked(c: Context): String? = sp(c).getString("locked", null)

    fun lockedLabel(c: Context): String? = CalendarVariants.byKey(locked(c))?.label

    fun variant(c: Context): CalendarVariants.Variant? = CalendarVariants.byKey(locked(c))

    private fun log(c: Context, text: String) = WatchHost.logApp(c.applicationContext as Application, "calendar-fix", text)

    /** Locks in the first thing the probe found (or [key]). */
    fun lock(c: Context, key: String? = null): Boolean {
        val k = key ?: found(c).firstOrNull()?.key ?: return false
        sp(c).edit().putString("locked", k).apply()
        log(c, "locked in: $k (${CalendarVariants.byKey(k)?.label}); scheduled pulls ask this way from now on")
        return true
    }

    fun reset(c: Context, why: String = "by hand") {
        val was = locked(c)
        sp(c).edit().remove("locked").apply()
        log(c, "reset to default ($why)" + (was?.let { ", was $it" } ?: ""))
    }

    /** A notification and a log line for something the app wants noticed. */
    fun flag(c: Context, title: String, text: String) {
        log(c, "FLAG: $title: $text")
        Notifier.post(c, PhoneNotice(Notifier.CH_SCHEDULE, NOTE_ID, title, text, kind = "status"))
    }

    fun foundText(c: Context): String? = found(c).takeIf { it.isNotEmpty() }?.joinToString("; ") { it.label }
}
