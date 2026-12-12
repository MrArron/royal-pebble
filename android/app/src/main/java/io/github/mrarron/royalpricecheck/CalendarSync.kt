package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit
import io.github.mrarron.royalpebble.royal.RoyalAuth
import io.github.mrarron.royalpebble.royal.RoyalCalendar
import io.github.mrarron.royalpebble.royal.RoyalClient
import io.github.mrarron.royalpebble.royal.ShipSession
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport
import io.github.mrarron.royalpebble.settings.CalendarPullRules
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
    class Fetch(val store: io.github.mrarron.royalpebble.store.CruiseStore, val read: RoyalCalendar.Read?, val problem: String?, val signedIn: RoyalAuth? = null)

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
        return Fetch(store, read, if (read.items == null) "Your Royal calendar could not be read: ${read.problem}." else null, signedIn)
    }

    /** Minutes between the calendar's own pulls (0 = only with refreshes). See [CalendarPullRules]. */
    fun pullMinutes(c: Context): Int = CalendarPullRules.sanitize(sp(c).getInt("pull_min", 0))

    fun setPullMinutes(c: Context, minutes: Int) {
        val m = CalendarPullRules.sanitize(minutes)
        sp(c).edit().putInt("pull_min", m).apply()
        WatchHost.logApp(c.applicationContext as Application, "calendar", "pull interval set: " + CalendarPullRules.label(m))
        reschedule(c)
    }

    /** Starts, changes or stops the periodic pull to match the switch and the interval. Safe to call any time. */
    fun reschedule(c: Context) {
        val wm = WorkManager.getInstance(c)
        val m = pullMinutes(c)
        if (!enabled(c) || m == 0) {
            wm.cancelUniqueWork(PullWorker.NAME)
            return
        }
        val req = PeriodicWorkRequestBuilder<PullWorker>(m.toLong(), TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        wm.enqueueUniquePeriodicWork(PullWorker.NAME, ExistingPeriodicWorkPolicy.UPDATE, req)
    }

    // The sign-in the pulls made, kept in memory only so a pull every 15 minutes doesn't sign in every time.
    private var held: Triple<RoyalAuth, Long, String>? = null
    private var lastPullAt = 0L

    @Synchronized
    private fun heldFor(email: String, now: Long): RoyalAuth? =
        held?.takeIf { it.third == email.lowercase() && CalendarPullRules.canReuse(it.second, it.first.expiresAtMs, now) }?.first

    /** One scheduled pull: calendar only (no schedule, price or booking download). Returns a screen line. */
    fun pull(app: Application): String {
        val now = System.currentTimeMillis()
        val gap = CalendarPullRules.gapMinutes(lastPullAt, now)?.let { ", ${it} min since the last pull" } ?: ""
        lastPullAt = now
        val account = RoyalAccount.current(app)
        val email = account?.email ?: ShipSession.decode(PasswordVault.shipTestSession(app))?.email
        if (email == null) {
            WatchHost.logApp(app, "calendar", "scheduled pull: skipped: no Royal login saved$gap")
            return "Save your Royal login first."
        }
        val reuse = heldFor(email, now) ?: RoyalSync.signIn.peek(email)
        val line = run(app, "scheduled pull (every ${pullMinutes(app)} min$gap)", email, account?.password, reuse, true, remember = true)
        return line
    }

    /**
     * Reads the shown sailing's calendar and stars it. [auth] is the refresh's sign-in; without one, [maySignIn]
     * makes one try, and failing that the saved sign-in is used. Blocks. Returns a line for the screen.
     */
    @Synchronized
    fun run(app: Application, why: String, email: String, password: String?, auth: RoyalAuth?, maySignIn: Boolean, remember: Boolean = false): String {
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
            if (remember && got.signedIn != null) synchronized(this) {
                if (held?.first !== got.signedIn) held = Triple(got.signedIn, started, email.lowercase())
            }
            val items = read.items
            if (items == null) {
                synchronized(this) { held = null }   // the next pull signs in afresh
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

    /** The periodic pull (Ship Wi-Fi page > Pull every). Calendar only; does nothing while the switch is off. */
    class PullWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
        override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
            val app = applicationContext as Application
            if (!enabled(app) || pullMinutes(app) == 0) return@withContext Result.success()
            pull(app)
            Result.success()
        }

        companion object { const val NAME = "calendar-pull" }
    }
}
