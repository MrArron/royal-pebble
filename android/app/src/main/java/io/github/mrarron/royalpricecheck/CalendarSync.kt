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
import io.github.mrarron.royalpebble.settings.CalendarEmptyGuard
import io.github.mrarron.royalpebble.royal.CalendarHosts
import io.github.mrarron.royalpebble.settings.CalendarPullRules
import io.github.mrarron.royalpebble.settings.PullLogSummary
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
                val retry: String? = null,
                /** "new login" when this read signed in to Royal, "reused" when it used a sign-in already held, "saved" when it fell back to the saved one. */
                val loginKind: String = "")

    /** Signs in if allowed and reads the calendar (with the guest's reminders when [withReminders]). Blocks. */
    fun fetch(app: Application, email: String, password: String?, auth: RoyalAuth?, maySignIn: Boolean, withReminders: Boolean): Fetch {
        val store = CruiseHome.store(app)
        val sailing = store.sailing() ?: return Fetch(store, null, "Download your sailing first.")
        val date8 = sailing.sailDate.replace("-", "")
        // A locked-in way of asking (Settings > Ship Wi-Fi > Calendar probe): the first try uses it.
        val lockKey = CalendarFix.locked(app)
        val lock = CalendarFix.variant(app)
        var madeLogin = false
        fun signInNow(): Pair<RoyalAuth?, Boolean> {
            if (!maySignIn || password == null) return null to false
            madeLogin = true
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
        // An empty calendar never replaces one that had entries (the first empty reply is ignored, a second believed).
        val slot = "${sailing.shipCode}|${sailing.sailDate}"
        read.items?.let { got ->
            val p = sp(app)
            val last = p.getInt("last_n_$slot", 0)
            val streak = p.getInt("empty_$slot", 0)
            if (CalendarEmptyGuard.ignore(got.size, last, streak)) {
                p.edit().putInt("empty_$slot", streak + 1).apply()
                read = RoyalCalendar.Read(null, CalendarEmptyGuard.note(last), read.keep, read.signIn, read.used, read.shape, read.hostUrl, read.hostNote, read.marker)
            } else {
                p.edit().putInt("empty_$slot", 0).apply { if (got.isNotEmpty()) putInt("last_n_$slot", got.size) }.apply()
            }
        }
        val loginKind = if (madeLogin && !(signedIn == null)) "new login" else if (signedIn != null) "reused" else "saved"
        return Fetch(store, read, if (read.items == null) "Your Royal calendar could not be read: ${read.problem}." else null, signedIn, retry, loginKind)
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
        runCatching { io.github.mrarron.royalpricecheck.watch.WatchSeenStore.observeClock(app) }   // every wake looks at the zone
        // The calendar address that worked is kept (aws-prd on a ship); a change of network asks api.rccl.com once again.
        runCatching {
            val net = ProbeNet.kind(app)
            val was = sp(app).getString("host_net", null)
            if (was != null && was != net) {
                CalendarHosts.askAgain(CalendarHostMemory(app))
                WatchHost.logApp(app, "calendar-host", "network changed ($was -> $net): api.rccl.com is asked first once more")
            }
            if (was != net) sp(app).edit().putString("host_net", net).apply()
        }
        // A scheduled pull writes one line (and only some of them; see PullLogSummary); other reads write what they always did.
        val scheduled = why.startsWith("scheduled pull")
        val notes = ArrayList<String>()
        fun log(text: String) = WatchHost.logApp(app, "calendar", "$why: $text, ${System.currentTimeMillis() - started} ms")
        fun note(text: String) { if (scheduled) notes += text else log(text) }
        /** The pull's outcome: a full line, or a count in the hourly summary. */
        fun finish(ok: Boolean, reason: String?, text: String, read: RoyalCalendar.Read?) {
            if (!scheduled) { log(text); return }
            val ms = System.currentTimeMillis() - started
            val line = "$why: " + (notes + text).joinToString("; ") + ", $ms ms"
            val lines = synchronized(this) {
                val sum = PullLogSummary.fromJson(sp(app).getString("pull_summary", null))
                sum.record(PullLogSummary.Pull(started, ok, reason, ms, read?.hostUrl?.let { CalendarHosts.label(it) }.orEmpty(),
                    read?.marker.orEmpty(), ProbeNet.kind(app), line)).also { sp(app).edit().putString("pull_summary", sum.toJson()).apply() }
            }
            lines.forEach { WatchHost.logApp(app, "calendar", it) }
        }
        return try {
            if (TwoWayStars.mode(app) == io.github.mrarron.royalpebble.settings.StarSync.Mode.ON) {
                return TwoWayStars.sync(app, why, email, password, auth, maySignIn)
            }
            val got = fetch(app, email, password, auth, maySignIn, withReminders = false)
            val store = got.store
            val read = got.read
            if (read == null) {
                finish(false, "no sailing downloaded", "skipped: no sailing downloaded", null)
                return got.problem ?: "Download your sailing first."
            }
            if (remember && got.signedIn != null) synchronized(this) {
                if (held?.first !== got.signedIn) held = Triple(got.signedIn, started, email.lowercase())
            }
            val items = read.items
            val label = if (read.marker.isNotEmpty()) ", label ${read.marker}" else ""
            if (read.hostNote.isNotEmpty()) note("calendar address: ${read.hostNote}")
            got.retry?.let { note("sign-in: $it") }
            if (items == null) {
                if (read.problem?.startsWith("empty reply ignored") != true) synchronized(this) { held = null }   // the next pull signs in afresh
                // On a 401 the facts the probe would want, in one compact line (Settings > Ship Wi-Fi > Calendar probe).
                val facts = if (read.problem?.contains("HTTP 401") == true)
                    ", net=${ProbeNet.kind(app)}, token ${got.signedIn?.expiresAtMs?.let { "${(it - System.currentTimeMillis()) / 60_000} min left" } ?: "age unknown"}, lock=${CalendarFix.locked(app) ?: "none"}"
                else ""
                finish(false, failureReason(read.problem), "skipped: ${read.problem} (sign-in ${got.loginKind}$facts$label)", read)
                return "Your Royal calendar could not be read: ${read.problem}."
            }
            val r = CalendarStars.apply(store, items)
            finish(true, null, "synced from Royal: ${r.items} planned items, ${r.matched} matched, ${r.added} starred, " +
                "${r.already} already starred, ${r.removed} unstarred, ${r.unmatched} unmatched (sign-in ${got.loginKind}$label)", read)
            if (r.changed) WatchHost.storeChanged(app, "stars from the Royal calendar")
            "Royal calendar: ${r.items} entries, ${r.matched} matched your schedule, ${r.added} newly starred" +
                (if (r.removed > 0) ", ${r.removed} unstarred" else "") + "."
        } catch (e: Exception) {
            // Never e.message: it could quote a request. A calendar problem must not fail the refresh.
            finish(false, e.javaClass.simpleName, "skipped: ${e.javaClass.simpleName}", null)
            "Your Royal calendar could not be read (${e.javaClass.simpleName})."
        }
    }

    /** A short, countable reason for the hourly summary: "timeout", "HTTP 504", "empty reply", ... */
    internal fun failureReason(problem: String?): String = when {
        problem == null -> "failed"
        problem.startsWith("empty reply ignored") -> "empty reply"
        problem.startsWith("no calendar in the reply") -> "no calendar in the reply"
        Regex("HTTP (\\d{3})").find(problem) != null -> "HTTP " + Regex("HTTP (\\d{3})").find(problem)!!.groupValues[1]
        problem.contains("Timeout", ignoreCase = true) -> "timeout"
        else -> problem.take(40)
    }

    /**
     * Pulls only run from the day before the followed sailing starts to the day after it ends; outside that the job stays
     * scheduled but does nothing, and says so once a day in the log.
     */
    private fun inPullWindow(app: Application): Boolean {
        val dates = try {
            io.github.mrarron.royalpebble.settings.CruiseData.itinerary(io.github.mrarron.royalpricecheck.cruise.CruiseHome.store(app).bundle()).map { it.date }
        } catch (e: Exception) { emptyList() }
        val today = java.time.LocalDate.now().toString()
        if (io.github.mrarron.royalpebble.store.SailingGuard.pullWindowOpen(dates, today)) return true
        val p = sp(app)
        if (p.getString("window_logged", "") != today) {
            p.edit().putString("window_logged", today).apply()
            WatchHost.logApp(app, "calendar", "scheduled pulls paused: outside the followed sailing's dates (${dates.minOrNull()} to ${dates.maxOrNull()}, plus a day each side)")
        }
        return false
    }

    /** The periodic pull (Ship Wi-Fi page > Pull every). Calendar only; does nothing while the switch is off. */
    class PullWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
        override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
            val app = applicationContext as Application
            if (!enabled(app) || pullMinutes(app) == 0) return@withContext Result.success()
            if (!inPullWindow(app)) return@withContext Result.success()
            pull(app)
            Result.success()
        }

        companion object { const val NAME = "calendar-pull" }
    }
}
