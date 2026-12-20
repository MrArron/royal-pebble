package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import io.github.mrarron.royalpebble.royal.CalendarHosts
import io.github.mrarron.royalpricecheck.watch.WatchHost

/**
 * Which Royal calendar address worked last ([CalendarHosts]), kept between pulls. When api.rccl.com refuses
 * (as it can on a ship's Wi-Fi) the calendar reads use aws-prd.api.rccl.com, stay on it, and ask the first
 * again every few hours. Every change is a `calendar-host` line in the log.
 */
class CalendarHostMemory(private val app: Application) : CalendarHosts.Store {
    private val sp = app.getSharedPreferences("calendar_host", Context.MODE_PRIVATE)

    override var url: String?
        get() = sp.getString("url", null)
        set(v) {
            val was = sp.getString("url", null)
            sp.edit().apply { if (v == null) remove("url") else putString("url", v) }.apply()
            if (v != null && v != was) {
                WatchHost.logApp(app, "calendar-host", "calendar address is now ${CalendarHosts.label(v)}" +
                    (was?.let { " (was ${CalendarHosts.label(it)})" } ?: ""))
            }
        }

    override var defaultTriedAt: Long
        get() = sp.getLong("default_tried_at", 0)
        set(v) { sp.edit().putLong("default_tried_at", v).apply() }
}
