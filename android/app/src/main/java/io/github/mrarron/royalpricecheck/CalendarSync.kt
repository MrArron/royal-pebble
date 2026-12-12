package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import io.github.mrarron.royalpebble.royal.RoyalAuth
import io.github.mrarron.royalpebble.royal.RoyalCalendar
import io.github.mrarron.royalpebble.royal.RoyalClient
import io.github.mrarron.royalpebble.royal.ShipSession
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport
import io.github.mrarron.royalpebble.settings.CalendarStars
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import io.github.mrarron.royalpricecheck.watch.WatchHost

/**
 * Ship Wi-Fi mode (Settings > Ship Wi-Fi test; off by default): every Royal refresh also reads your Royal
 * calendar from api.rccl.com and stars those events ([CalendarStars]). It runs apart from the rest of the
 * refresh, so it can still work where only that address answers. Reads only: nothing is sent to your calendar.
 */
object CalendarSync {
    private fun sp(c: Context) = c.getSharedPreferences("calendar_sync", Context.MODE_PRIVATE)

    fun enabled(c: Context): Boolean = sp(c).getBoolean("on", false)

    fun setEnabled(c: Context, on: Boolean) {
        sp(c).edit().putBoolean("on", on).apply()
        WatchHost.logApp(c.applicationContext as Application, "calendar", "Ship Wi-Fi mode turned " + if (on) "on" else "off")
    }

    /** One calendar read for the shown sailing: the store, the read, or why not (a line for the screen). */
    class Fetch(val store: io.github.mrarron.royalpebble.store.CruiseStore, val read: RoyalCalendar.Read?, val problem: String?)

    /** Signs in if allowed and reads the calendar (with the guest's reminders when [withReminders]). Blocks. */
    fun fetch(app: Application, email: String, password: String?, auth: RoyalAuth?, maySignIn: Boolean, withReminders: Boolean): Fetch {
        val store = CruiseHome.store(app)
        val sailing = store.sailing() ?: return Fetch(store, null, "Download your sailing first.")
        val signedIn = auth ?: if (maySignIn && password != null) {
            runCatching { RoyalSync.signIn.get(email, password) { RoyalClient(UrlConnectionTransport(20_000)).login(email, password) }.first }.getOrNull()
        } else null
        val read = RoyalCalendar(UrlConnectionTransport(20_000)).read(
            signedIn, email, sailing.shipCode, sailing.sailDate.replace("-", ""),
            ShipSession.decode(PasswordVault.shipTestSession(app)), withReminders,
        )
        read.keep?.let { PasswordVault.saveShipTestSession(app, it.encode()) }
        return Fetch(store, read, if (read.items == null) "Your Royal calendar could not be read: ${read.problem}." else null)
    }

    /**
     * Reads the shown sailing's calendar and stars it. [auth] is the refresh's sign-in; without one, [maySignIn]
     * makes one try, and failing that the saved sign-in is used. Blocks. Returns a line for the screen.
     */
    @Synchronized
    fun run(app: Application, why: String, email: String, password: String?, auth: RoyalAuth?, maySignIn: Boolean): String {
        val started = System.currentTimeMillis()
        fun log(text: String) = WatchHost.logApp(app, "calendar", "$why: $text, ${System.currentTimeMillis() - started} ms")
        return try {
            if (TwoWayStars.mode(app) == io.github.mrarron.royalpebble.settings.StarSync.Mode.ON) {
                return TwoWayStars.sync(app, why, email, password, auth, maySignIn)
            }
            val got = fetch(app, email, password, auth, maySignIn, withReminders = false)
            val store = got.store
            val read = got.read
            if (read == null) {
                log("skipped: no sailing downloaded")
                return got.problem ?: "Download your sailing first."
            }
            val items = read.items
            if (items == null) {
                log("skipped: ${read.problem} (sign-in ${read.signIn})")
                return "Your Royal calendar could not be read: ${read.problem}."
            }
            val r = CalendarStars.apply(store, items)
            log("synced from Royal: ${r.items} planned items, ${r.matched} matched, ${r.added} starred, " +
                "${r.already} already starred, ${r.removed} unstarred, ${r.unmatched} unmatched (sign-in ${read.signIn})")
            if (r.changed) WatchHost.storeChanged(app, "stars from the Royal calendar")
            "Royal calendar: ${r.items} entries, ${r.matched} matched your schedule, ${r.added} newly starred" +
                (if (r.removed > 0) ", ${r.removed} unstarred" else "") + "."
        } catch (e: Exception) {
            // Never e.message: it could quote a request. A calendar problem must not fail the refresh.
            log("skipped: ${e.javaClass.simpleName}")
            "Your Royal calendar could not be read (${e.javaClass.simpleName})."
        }
    }
}
