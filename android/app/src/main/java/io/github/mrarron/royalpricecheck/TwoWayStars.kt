package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import io.github.mrarron.royalpebble.royal.RoyalAuth
import io.github.mrarron.royalpebble.royal.RoyalReminders
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport
import io.github.mrarron.royalpebble.settings.ReadBack
import io.github.mrarron.royalpebble.settings.RoyalReminderWriter
import io.github.mrarron.royalpebble.settings.StarSync
import io.github.mrarron.royalpebble.settings.StarSyncRun
import io.github.mrarron.royalpebble.settings.StarSyncSelfTest
import io.github.mrarron.royalpricecheck.watch.WatchHost
import kotlinx.serialization.json.JsonObject
import io.github.mrarron.royalpebble.royal.parseJson

/**
 * Two-way stars (Settings > Ship Wi-Fi test; off by default), on top of Ship Wi-Fi mode. Stars go to Royal's
 * calendar as reminders, and Royal's calendar comes back as stars ([StarSync]).
 *
 * Turning it on is three steps the guest sees and confirms: [check] (what would change, nothing sent), then
 * [enable] (a self-test with one throwaway reminder, a first full sync, a read back that must agree). Only
 * after that is the mode ON, and every calendar read then also sends the changes ([sync]).
 * Every step is a `twoway` line in the test log.
 */
object TwoWayStars {
    private fun sp(c: Context) = c.getSharedPreferences("two_way_stars", Context.MODE_PRIVATE)

    fun mode(c: Context): StarSync.Mode = runCatching { StarSync.Mode.valueOf(sp(c).getString("mode", "OFF")!!) }.getOrDefault(StarSync.Mode.OFF)

    private fun setMode(c: Context, m: StarSync.Mode) = sp(c).edit().putString("mode", m.name).apply()

    private fun log(app: Application, text: String) = WatchHost.logApp(app, "twoway", text)

    /** A test reminder that could not be deleted, to try again on the next run. */
    private fun leftover(c: Context): StarSync.Pushed? =
        sp(c).getString("leftover", null)?.let { runCatching { StarSync.Pushed.decode(parseJson(it) as JsonObject) }.getOrNull() }

    private fun setLeftover(c: Context, p: StarSync.Pushed?) =
        sp(c).edit().apply { if (p == null) remove("leftover") else putString("leftover", p.encode().toString()) }.apply()

    private fun writer(app: Application, got: CalendarSync.Fetch, email: String, password: String?, auth: RoyalAuth?): RoyalReminderWriter? {
        val read = got.read ?: return null
        val used = read.used ?: return null
        val known = read.items.orEmpty().mapNotNull { it.reminderId.ifEmpty { null } }.toSet()
        return RoyalReminderWriter(RoyalReminders(UrlConnectionTransport(20_000), used, url = read.hostUrl), got.store.sailing()!!.sailDate, known, confirmGone = { id ->
            // Ask the calendar afresh, twice, before a delete is called a failure.
            var gone: Boolean? = null
            for (i in 0 until 2) {
                if (i > 0) Thread.sleep(2_000)
                val items = CalendarSync.fetch(app, email, password, auth, maySignIn = true, withReminders = true).read?.items ?: continue
                gone = items.none { it.reminderId == id }
                if (gone) break
            }
            gone
        }, trace = { log(app, "write: $it") })
    }

    /** Turns it off. Nothing is deleted from Royal: the reminders already there stay. */
    fun off(app: Application) {
        setMode(app, StarSync.Mode.OFF)
        log(app, "off (reminders already on Royal were left alone)")
    }

    /** Step 1: reads Royal and says what would change. Sends nothing. Returns lines for the screen, and whether to offer step 2. */
    @Synchronized
    fun check(app: Application, email: String, password: String?, auth: RoyalAuth?): Pair<String, Boolean> {
        log(app, "check pressed (password saved: ${password != null}, fresh sign-in: ${auth != null})")
        val got = CalendarSync.fetch(app, email, password, auth, maySignIn = true, withReminders = true)
        val items = got.read?.items ?: run {
            log(app, "check skipped: ${got.read?.problem ?: "no sailing"}")
            return (got.problem ?: "Could not read your Royal calendar.") to false
        }
        val plan = StarSync.plan(got.store, items, StarSync.ledger(got.store))
        log(app, "check: ${items.size} calendar entries; plan ${plan.summary()}")
        setMode(app, StarSync.Mode.REVIEWED)
        val big = plan.writes > StarSyncRun.MAX_WRITES
        return "Would change: ${plan.summary()}.\n" +
            (if (big) "That is more than ${StarSyncRun.MAX_WRITES} reminders at once, so it won't send them. Star fewer events first." else
                "Nothing has been sent. Next: one throwaway reminder is added and deleted as a test, then both sides are brought together.") to !big
    }

    /** Step 2: self-test, first full sync, read back. Returns the lines for the screen. */
    @Synchronized
    fun enable(app: Application, email: String, password: String?, auth: RoyalAuth?): String {
        log(app, "enable pressed (mode ${mode(app)})")
        if (mode(app) == StarSync.Mode.OFF) { log(app, "enable stopped: the check has not been run"); return "Run the check first." }
        var got = CalendarSync.fetch(app, email, password, auth, maySignIn = true, withReminders = true)
        var w = writer(app, got, email, password, auth) ?: run {
            log(app, "enable stopped: ${got.read?.problem ?: "no sailing"}")
            return got.problem ?: "Could not read your Royal calendar."
        }
        val sailDate = got.store.sailing()!!.sailDate
        val test = StarSyncSelfTest.run(w, sailDate, {
            val read = CalendarSync.fetch(app, email, password, auth, maySignIn = true, withReminders = true).read
            ReadBack(read?.items, read?.shape.orEmpty().ifEmpty { read?.problem.orEmpty() })
        }, leftover(app))
        setLeftover(app, test.leftover)
        log(app, "self-test: ${if (test.ok) "passed" else "failed"}: ${test.log}")
        if (!test.ok) {
            return "Self-test failed: ${test.log}. Nothing was synced; two-way stays off." +
                (if (test.leftover != null) " A reminder named \"${StarSyncSelfTest.TITLE}\" (day 2, 12:00 pm) may still be on your Royal calendar: run this again to delete it, or delete it in the Royal app." else "")
        }
        got = CalendarSync.fetch(app, email, password, auth, maySignIn = true, withReminders = true)
        w = writer(app, got, email, password, auth) ?: run {
            log(app, "enable stopped: second read failed: ${got.read?.problem ?: "no sailing"}")
            return "Could not read your Royal calendar again."
        }
        val first = StarSyncRun.run(got.store, got.read!!.items!!, w, dryRun = false)
        log(app, "first sync: ${first.logText()}")
        if (!first.done) { log(app, "enable stopped part way: ${first.stopped}"); return "Stopped part way (${first.stopped}). What was sent is kept; two-way stays off. Run it again to continue." }
        WatchHost.storeChanged(app, "stars from the Royal calendar")
        val again = CalendarSync.fetch(app, email, password, auth, maySignIn = true, withReminders = true)
        val items = again.read?.items ?: run {
            log(app, "enable stopped: read-back failed: ${again.read?.problem}")
            return "Synced, but the read-back failed (${again.read?.problem}); two-way stays off."
        }
        val verify = StarSync.plan(again.store, items, StarSync.ledger(again.store))
        log(app, "verify: plan ${verify.summary()}, settled=${verify.settled}")
        if (!verify.settled) { log(app, "enable stopped: sides still differ"); return "The two sides still differ after the sync (${verify.summary()}); two-way stays off." }
        setMode(app, StarSync.Mode.ON)
        log(app, "on")
        return "Two-way stars are on. Sent: ${first.added} added to Royal, ${first.unstarred} unstarred here. Both sides agree."
    }

    /** Every calendar read while ON: pulls, then sends the changes. Returns a line for the screen. */
    fun sync(app: Application, why: String, email: String, password: String?, auth: RoyalAuth?, maySignIn: Boolean): String {
        val started = System.currentTimeMillis()
        val got = CalendarSync.fetch(app, email, password, auth, maySignIn, withReminders = true)
        val items = got.read?.items
        if (items == null) {
            log(app, "$why: skipped: ${got.read?.problem ?: "no sailing"}")
            return got.problem ?: "Could not read your Royal calendar."
        }
        val w = writer(app, got, email, password, auth) ?: return "Could not read your Royal calendar."
        val r = StarSyncRun.run(got.store, items, w, dryRun = false)
        log(app, "$why: ${r.logText()}, ${System.currentTimeMillis() - started} ms")
        if (!r.settled) WatchHost.storeChanged(app, "stars from the Royal calendar")
        return "Two-way: ${r.added} added to Royal, ${r.removed} taken off, ${r.unstarred} unstarred here" + (r.stopped?.let { " (stopped: $it)" } ?: "") + "."
    }
}
