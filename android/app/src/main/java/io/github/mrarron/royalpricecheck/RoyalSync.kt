package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import io.github.mrarron.royalpebble.alerts.SailingView
import io.github.mrarron.royalpebble.royal.RoyalCatalog
import io.github.mrarron.royalpebble.royal.RoyalClient
import io.github.mrarron.royalpebble.royal.RoyalParse
import io.github.mrarron.royalpebble.royal.SignInCache
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport
import io.github.mrarron.royalpebble.settings.DownloadOutcome
import io.github.mrarron.royalpebble.settings.DownloadService
import io.github.mrarron.royalpebble.settings.PullRules
import io.github.mrarron.royalpebble.settings.formatStamp
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import io.github.mrarron.royalpricecheck.watch.WatchHost
import java.time.ZoneId

/**
 * The one way the app pulls the sailing's data from Royal Caribbean (Kotlin side): the schedule, your
 * booking details and, when it's wanted, the Cruise Planner list, all on one sign-in and saved in one
 * place. The pull-down refresh ([RoyalRefresh]), Trip's Download and the background schedule refresh all
 * come through [run], so every screen shows the same data and says when it was fetched ([status]).
 *
 * The sign-in is [signIn], shared with the price check: jdeath's unchanged script is handed the same
 * token (PythonBridge), so one refresh signs in to Royal once. A sailing downloaded with the same or more
 * in the last few minutes is not pulled again ([PullRules.syncIsFresh]).
 */
object RoyalSync {
    private val lock = Any()
    private const val CATALOG_MAX_AGE_MS = 24L * 3600 * 1000

    /** The app's one Royal sign-in, in memory, reused for a few minutes (see [SignInCache]). */
    val signIn = SignInCache()

    private fun sp(c: Context) = c.getSharedPreferences("royal_sync", Context.MODE_PRIVATE)

    /** What the last sync fetched and when (0 = never). */
    data class Status(
        val scheduleAt: Long, val bookingsOk: Boolean, val bookingsNote: String?,
        val catalogAt: Long, val catalogCount: Int, val why: String,
        val catalogPartial: String? = null,
    )

    /**
     * What the last sync fetched and when (0 = never). The planner list part is the shown sailing's
     * ([catalogPartial]: the categories the last load couldn't read, kept from the copy before or missing).
     */
    fun status(c: Context): Status = sp(c).let {
        val key = activeKey(c)
        Status(it.getLong("schedule_at", 0), it.getBoolean("bookings_ok", false), it.getString("bookings_note", null),
            catalogAt(c, key), if (key == null) 0 else Prefs.catalogItems(c, key).size, it.getString("why", "") ?: "",
            if (key == null) null else it.getString("catalog_partial_$key", null))
    }

    /** The shown sailing's key (SailingView.key), or null when none is downloaded. Moves an older build's one list there. */
    fun activeKey(c: Context): String? {
        val s = CruiseHome.store(c.applicationContext as Application).sailing() ?: return null
        val key = SailingView.key(s.shipCode, s.sailDate)
        Prefs.legacyCatalog(c)?.let { legacy ->
            // Earlier builds kept one planner list, loaded with the sailing shown then: give it to the shown sailing.
            if (Prefs.catalogItems(c, key).isEmpty()) {
                Prefs.setCatalogItems(c, key, io.github.mrarron.royalpebble.royal.RoyalCatalog.decode(legacy))
                sp(c).edit().putLong("catalog_at_$key", sp(c).getLong("catalog_at", 0)).apply()
            }
            Prefs.dropLegacyCatalog(c)
        }
        return key
    }

    private fun catalogAt(c: Context, key: String?): Long = if (key == null) 0 else sp(c).getLong("catalog_at_$key", 0)

    /** The shown sailing's planner list (Prices > Watches' picker). */
    fun catalog(c: Context): List<io.github.mrarron.royalpebble.royal.CatalogItem> =
        activeKey(c)?.let { Prefs.catalogItems(c, it) } ?: emptyList()

    /** True when the shown sailing's planner list is loaded and a day old: the background refresh renews it on its own sign-in. */
    fun catalogDue(c: Context, now: Long): Boolean {
        val s = status(c)
        return s.catalogCount > 0 && now - s.catalogAt >= CATALOG_MAX_AGE_MS
    }

    fun stamp(ms: Long): String = formatStamp(ms, ZoneId.systemDefault())

    /** "Spa kept from the last good copy" for the screens, or null when the last load read every category. */
    private fun partialNote(m: RoyalCatalog.Merged): String? {
        if (!m.partial) return null
        return listOfNotNull(
            m.kept.takeIf { it.isNotEmpty() }?.let { it.joinToString() + " didn't load, kept from the last good copy" },
            m.missing.takeIf { it.isNotEmpty() }?.let { it.joinToString() + " didn't load" },
        ).joinToString("; ")
    }

    /** Ship Wi-Fi mode's calendar read, for the shown sailing only ([CalendarSync]). */
    private fun calendar(app: Application, ship: RoyalParse.Ship, sailDate: String, login: DownloadService.Login?, why: String, maySignIn: Boolean) {
        if (login == null || !CalendarSync.enabled(app)) return
        val shown = CruiseHome.store(app).sailing() ?: return
        if (shown.shipCode != ship.code || shown.sailDate != sailDate) return
        CalendarSync.run(app, why, login.email, login.password, signIn.peek(login.email), maySignIn)
    }

    private fun sailingKey(ship: String, date: String) = ship.uppercase() + "_" + date.replace("-", "")

    /**
     * Downloads [sailDate] for [ship] (with [login], also the booking details; with [withCatalog] and a
     * login, also the planner list on the same sign-in) and keeps the result. Blocks; one sync at a time.
     * Writes one `sync` line to the app log. [why] names the caller there. Returns [DownloadOutcome.Fresh]
     * without asking Royal when this sailing was downloaded with as much a few minutes ago.
     */
    fun run(app: Application, ship: RoyalParse.Ship, sailDate: String, login: DownloadService.Login?, withCatalog: Boolean, why: String, makeActive: Boolean = true,
            addBooked: Boolean = false): DownloadOutcome {
        synchronized(lock) {
            // A cruise under way keeps the watch: another sailing is kept and updated but never becomes the followed one.
            @Suppress("NAME_SHADOWING")
            val makeActive = makeActive && !CruiseHome.holds(app, ship.code, sailDate).also {
                if (it && makeActive) WatchHost.logApp(app, "sailing", "$why: ${ship.code} $sailDate kept without switching to it (the cruise under way keeps the watch)")
            }
            val started = System.currentTimeMillis()
            val key = sailingKey(ship.code, sailDate)
            val listKey = SailingView.key(ship.code, sailDate)
            val p = sp(app)
            val wantCatalog = withCatalog && login != null
            val lastOk = p.getLong("ok_at_$key", 0)
            if (PullRules.syncIsFresh(lastOk, p.getBoolean("ok_login_$key", false), login != null, wantCatalog, catalogAt(app, listKey), started)) {
                val min = (started - lastOk) / 60_000
                WatchHost.logApp(app, "sync", "$why: skipped, ${ship.code} $sailDate was downloaded $min min ago (kept that copy, nothing asked of Royal)")
                if (makeActive) CruiseHome.store(app).activate(ship.code, sailDate)
                calendar(app, ship, sailDate, login, why, maySignIn = true)
                return DownloadOutcome.Fresh(min)
            }
            val store = CruiseHome.store(app)
            val beforeBundle = store.bundleOf(ship.code, sailDate)
            val reusedBefore = login?.let { signIn.peek(it.email) } != null
            val counting = io.github.mrarron.royalpebble.royal.CountingTransport(UrlConnectionTransport())
            val service = DownloadService(RoyalClient(counting), CruiseHome.store(app))
            val outcome = service.download(ship, sailDate, login, wantCatalog, makeActive, signIn, addBooked = addBooked)
            val ms = System.currentTimeMillis() - started
            // Before a failure forgets the sign-in; after a failed download, no second sign-in attempt.
            calendar(app, ship, sailDate, login, why, maySignIn = outcome !is DownloadOutcome.Failed)
            val signInText = if (login == null) "no sign-in" else if (reusedBefore) "reused sign-in" else "one sign-in"
            when (outcome) {
                is DownloadOutcome.Done -> {
                    val e = p.edit().putLong("schedule_at", started).putString("why", why)
                        .putLong("ok_at_$key", started).putBoolean("ok_login_$key", login != null && outcome.mineError == null)
                    var catalogText = "planner list not asked for"
                    if (login != null) {
                        e.putBoolean("bookings_ok", outcome.mineError == null).putString("bookings_note", outcome.mineError)
                    }
                    if (wantCatalog) {
                        val r = outcome.catalog
                        val old = Prefs.catalogItems(app, listKey)
                        if (r != null && r.items.isNotEmpty()) {
                            // A category that failed twice keeps this sailing's last good copy (RoyalCatalog.keepGood).
                            val m = RoyalCatalog.keepGood(old, r)
                            Prefs.setCatalogItems(app, listKey, m.items)
                            e.putLong("catalog_at_$listKey", started)
                            e.putString("catalog_partial_$listKey", partialNote(m))
                            catalogText = "planner list ${m.items.size} items (${RoyalCatalog.groupCounts(m.items)})" +
                                (if (r.retried.isNotEmpty()) ", retried ${r.retried.joinToString()}" else "") +
                                (if (m.kept.isNotEmpty()) ", PARTIAL: ${m.kept.joinToString()} failed, kept the last good copy" else "") +
                                (if (m.missing.isNotEmpty()) ", PARTIAL: ${m.missing.joinToString()} failed, none kept" else "")
                        } else {
                            catalogText = "planner list " + (outcome.catalogError ?: if (r != null) "empty" else "not loaded") +
                                (if (old.isNotEmpty()) ", kept the last good copy (${old.size} items)" else "")
                        }
                    }
                    if (outcome.added.isNotEmpty()) catalogText += ", added from your bookings: ${outcome.added.joinToString()}"
                    if (outcome.addFailed.isNotEmpty()) catalogText += ", could not add: ${outcome.addFailed.joinToString()}"
                    e.apply()
                    WatchHost.logApp(app, "sync", "$why: schedule ok, " +
                        (if (login == null) "bookings not asked for" else if (outcome.mineError == null) "bookings ok" else "bookings failed (${outcome.mineError})") +
                        (outcome.saved.keptOrders?.let { ", bookings: ${it}, kept the last booking list" } ?: "") +
                        ", $catalogText, $signInText, $ms ms, ${counting.text()}")
                    p.edit().putLong("last_download_ms", ms).apply()
                    outcome.added.forEach { WatchHost.logApp(app, "sailing", "added $it from your bookings (not shown: the app still follows the sailing it showed)") }
                    // Moved and cancelled starred or booked events: phone and watch alert (ScheduleChangeNotify).
                    if (outcome.saved.sameSailing) runCatching {
                        val shown = store.sailing()
                        val stars = if (shown != null && shown.shipCode == ship.code && shown.sailDate == sailDate)
                            ((store.read(io.github.mrarron.royalpebble.store.CruiseStore.STAR_CHANGES) as? kotlinx.serialization.json.JsonObject)?.get("list") as? kotlinx.serialization.json.JsonArray).orEmpty()
                        else emptyList()
                        ScheduleChangeNotify.afterDownload(app, why, ship.code, ship.name, sailDate, beforeBundle, store.bundleOf(ship.code, sailDate), stars)
                    }.onFailure { WatchHost.logApp(app, "changes", "alert failed unexpectedly (${it::class.java.simpleName})") }
                }
                is DownloadOutcome.Failed -> {
                    // A rejected or refused sign-in must not be handed on to the price check.
                    if (login != null) signIn.forget()
                    WatchHost.logApp(app, "sync", "$why: FAILED (${outcome.error}), $signInText, $ms ms")
                }
                is DownloadOutcome.Fresh -> {}
            }
            return outcome
        }
    }
}
