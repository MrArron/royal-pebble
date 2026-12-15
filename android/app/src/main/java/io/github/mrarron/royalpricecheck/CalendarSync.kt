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
    class Fetch(val store: io.github.mrarron.royalpebble.store.CruiseStore, val read: RoyalCalendar.Read?, val problem: String?, val signedIn: RoyalAuth? = null,
                /** Set when Royal refused a kept sign-in (401) and a new one was tried: how that went, for the log. */
                val retry: String? = null)

    /** Signs in if allowed and reads the calendar (with the guest's reminders when [withReminders]). Blocks. */
    fun fetch(app: Application, email: String, password: String?, auth: RoyalAuth?, maySignIn: Boolean, withReminders: Boolean): Fetch {
        val store = CruiseHome.store(app)
        val sailing = store.sailing() ?: return Fetch(store, null, "Download your sailing first.")
        val date8 = sailing.sailDate.replace("-", "")
        // A locked-in way of asking (Settings > Ship Wi-Fi > Calendar probe): the first try uses it.
        val lockKey = CalendarFix.locked(app)
        val lock = CalendarFix.variant(app)
        fun signInNow(): Pair<RoyalAuth?, Boolean> {
            if (!maySignIn || password == null) return null to false
            val got = runCatching { RoyalSync.signIn.get(email, password) { RoyalClient(UrlConnectionTransport(20_000)).login(email, password) } }.getOrNull()
            return got?.first to (got?.second == true)
        }
        fun request(a: RoyalAuth?, useLock: Boolean) = RoyalCalendar(if (useLock) ProbeNet.transportFor(app, lockKey) else UrlConnectionTransport(20_000), hosts = CalendarHostMemory(app)).read(
            a, email, sailing.shipCode, date8, ShipSession.decode(PasswordVault.shipTestSession(app)), withReminders,
            variant = lock?.takeIf { useLock && (it.key.startsWith("shape:") || it.key.startsWith("host:")) },
        )
        // Whether the sign-in used was one kept from an earlier request (handed in, or the shared one reused).
        var kept = auth != null
        var signedIn = auth
        if (lockKey == "signin:new" && maySignIn && password != null) {
            RoyalSync.signIn.forget(); forgetHeld(); signedIn = null; kept = false
        }
        if (signedIn == null) signInNow().let { signedIn = it.first; kept = it.second }
        var read = request(signedIn, true)
        var retry: String? = null
        // Royal ends a sign-in after about an hour. A kept one that is refused is dropped and replaced once.
        if (read.items == null && CalendarPullRules.retryWithNewSignIn(read.problem, kept) && maySignIn && password != null) {
            RoyalSync.signIn.forget()
            forgetHeld()
            val again = signInNow().first
            if (again != null) {
                signedIn = again
                read = request(again, true)
                retry = "401 on a kept sign-in, signed in again: " + (if (read.items != null) "ok" else read.problem)
            } else retry = "401 on a kept sign-in, signing in again failed"
        }
        // A locked-in way that fails is dropped once the default works again, and that is flagged.
        if (read.items == null && lockKey != null && read.problem?.startsWith("calendar") == true) {
            val plain = request(signedIn, false)
            if (plain.items != null) {
                CalendarFix.reset(app, "the locked-in way failed (${read.problem}) and the default works")
                CalendarFix.flag(app, "Calendar: locked-in setting stopped working", "It was refused (${read.problem}). The app went back to the default way, which works now.")
                read = plain
            } else {
                retry = (retry?.let { "$it; " } ?: "") + "locked-in way and default both refused"
            }
        }
        read.keep?.let { PasswordVault.saveShipTestSession(app, it.encode()) }
        return Fetch(store, read, if (read.items == null) "Your Royal calendar could not be read: ${read.problem}." else null, signedIn, retry)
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
        AtSeaRefresh.reschedule(c)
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
    private fun forgetHeld() { held = null }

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
            if (read.hostNote.isNotEmpty()) log("calendar address: ${read.hostNote}")
            got.retry?.let { log("sign-in: $it") }
            if (items == null) {
                synchronized(this) { held = null }   // the next pull signs in afresh
                // On a 401 the facts the probe would want, in one compact line (Settings > Ship Wi-Fi > Calendar probe).
                val facts = if (read.problem?.contains("HTTP 401") == true)
                    ", net=${ProbeNet.kind(app)}, token ${got.signedIn?.expiresAtMs?.let { "${(it - System.currentTimeMillis()) / 60_000} min left" } ?: "age unknown"}, lock=${CalendarFix.locked(app) ?: "none"}"
                else ""
                log("skipped: ${read.problem} (sign-in ${read.signIn}$facts)")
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
