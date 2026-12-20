package io.github.mrarron.royalpricecheck.watch

import android.app.Application
import android.content.Context
import kotlinx.coroutines.launch
import io.github.mrarron.royalpebble.settings.ClockWatch
import io.github.mrarron.royalpebble.settings.WatchSeen
import io.github.mrarron.royalpebble.watch.WireDict
import io.github.mrarron.royalpebble.watch.WireValue
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import java.util.TimeZone

/**
 * The app's own, passive check of what the watch reports (SAVED and the alert
 * entries of LOG), whoever answers the watch: PebbleKit JS or this app. It only
 * listens; the listener service still ACKs everything. Kept in SharedPreferences
 * (no cruise text), read by Ready to sail on Trip.
 */
object WatchSeenStore {
    private fun sp(c: Context) = c.getSharedPreferences("watch_seen", Context.MODE_PRIVATE)

    fun saved(c: Context): WatchSeen.Saved? = WatchSeen.Saved.decode(sp(c).getString("saved", null))
    fun alert(c: Context): WatchSeen.Alert? = WatchSeen.Alert.decode(sp(c).getString("alert", null))
    fun clock(c: Context): ClockWatch.Seen? = ClockWatch.Seen.decode(sp(c).getString("clock", null))

    /** When Settings > Watch > Test alerts was last pressed (epoch ms), 0 when never. */
    fun alertTestStartedMs(c: Context): Long = sp(c).getLong("alert_test_at", 0)
    fun setAlertTestStartedMs(c: Context, at: Long) = sp(c).edit().putLong("alert_test_at", at).apply()

    private fun int(v: WireValue?): Int? = when (v) {
        is WireValue.Int32 -> v.value
        is WireValue.UInt32 -> v.value.toInt()
        else -> null
    }

    /**
     * Looks at one message from the watch. Never throws and never changes how the
     * message is answered. SAVED lines go to the test log when they differ from
     * the last or 10 minutes have passed; every alert-fired entry is logged.
     */
    @Synchronized
    fun observe(c: Context, dict: WireDict) {
        val keys = WatchLink.keys
        val type = int(dict[keys.id("msg_type") ?: return]) ?: return
        val now = System.currentTimeMillis()
        when (type) {
            WatchSeen.MSG_SAVED -> {
                val cutoff = int(dict[keys.id("saved_cutoff") ?: return]) ?: return
                val bytes = int(dict[keys.id("saved_bytes") ?: return]) ?: return
                val max = int(dict[keys.id("saved_max") ?: return]) ?: return
                val sail = runCatching { CruiseHome.store(c.applicationContext as Application).sailing()?.sailDate }.getOrNull()
                val prev = saved(c)
                val seen = WatchSeen.Saved(now, sail, cutoff, bytes, max)
                val e = sp(c).edit().putString("saved", seen.encode())
                if (WatchSeen.worthLogging(prev, seen, sp(c).getLong("saved_logged", 0))) {
                    e.putLong("saved_logged", now)
                    WatchHost.logApp(c, "watch", "[app] saw from the watch: ${seen.describe()} " +
                        "(this is the app's own check; ${if (WatchPrefs.serves(c)) "the app" else "PebbleKit JS"} answered)")
                }
                e.apply()
            }
            WatchSeen.MSG_LOG -> {
                val bytes = (dict[keys.id("log_entries") ?: return] as? WireValue.Bytes)?.value ?: return
                val a = WatchSeen.alertFrom(bytes, alert(c)) ?: return
                sp(c).edit().putString("alert", a.encode()).apply()
                val test = alertTestStartedMs(c)
                WatchHost.logApp(c, "watch", "[app] saw from the watch: an alert fired ${a.late} s late${if (a.late > 3600) " (over an hour: treat the lateness figure as unreliable)" else ""}, " +
                    "${if (a.opened) "it opened the app" else "the app was open"} (${a.count} seen so far)" +
                    (if (test > 0 && a.atMs >= test && a.atMs - test < 15 * 60_000) ", within 15 min of pressing Test alerts" else ""))
            }
        }
    }

    /**
     * The phone's UTC offset now, remembered so a move (automatic time zone on a ship's network)
     * shows in Ready to sail. Logs the move once. Returns the state to show.
     */
    /**
     * The phone's UTC offset in minutes right now. A long-running app can hold on to the zone it started with, so the
     * default is dropped first and read again from the system.
     */
    fun phoneOffsetMin(now: Long = System.currentTimeMillis()): Int {
        runCatching { TimeZone.setDefault(null) }
        return TimeZone.getDefault().getOffset(now) / 60000
    }

    @Synchronized
    fun observeClock(c: Context): ClockWatch.Seen {
        val now = System.currentTimeMillis()
        val offset = phoneOffsetMin(now)
        val prev = clock(c)
        val next = ClockWatch.observe(prev, offset, now)
        if (next != prev) {
            sp(c).edit().putString("clock", next.encode()).apply()
            if (prev != null) {
                WatchHost.logApp(c, "clock", "[app] phone clock moved from ${ClockWatch.format(prev.offsetMin)} to " +
                    "${ClockWatch.format(offset)} (zone ${TimeZone.getDefault().id})")
                // The watch's wakeups were planned in the old zone and would fire an hour off: open the app on the
                // watch so it plans them again now, not whenever the next alert happens to open it.
                if (io.github.mrarron.royalpricecheck.AppPhase.current(c) == io.github.mrarron.royalpebble.settings.TripPhase.Phase.ONBOARD) {
                    kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch {
                        WatchHost.logApp(c, "clock", "[app] " + WatchLink.openOnWatch(c))
                    }
                }
            } else {
                WatchHost.logApp(c, "clock", "[app] phone clock is ${ClockWatch.format(offset)} (zone ${TimeZone.getDefault().id})")
            }
        }
        return next
    }
}
