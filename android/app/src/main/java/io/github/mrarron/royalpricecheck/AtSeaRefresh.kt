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
import io.github.mrarron.royalpebble.royal.RoyalParse
import io.github.mrarron.royalpebble.settings.DownloadOutcome
import io.github.mrarron.royalpebble.settings.DownloadService
import io.github.mrarron.royalpebble.settings.TripPhase
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import io.github.mrarron.royalpricecheck.cruise.ScheduleRefresh
import io.github.mrarron.royalpricecheck.watch.WatchHost
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * Ship Wi-Fi mode's schedule and booking refresh. The price check's refresh pauses on board
 * ([CheckWorker]); this one runs there instead, once an hour while Ship Wi-Fi mode is on and the app is
 * on board with a saved Royal login. It downloads the shown sailing's schedule and your bookings (no
 * planner list, no prices), so an event Royal moved or cancelled reaches your stars, the watch and
 * [ScheduleChangeNotify]'s alerts without opening the app. Log lines (kind `at-sea`).
 */
object AtSeaRefresh {
    const val NAME = "at-sea-refresh"
    const val EVERY_MINUTES = 60L

    fun reschedule(c: Context) {
        val wm = WorkManager.getInstance(c)
        if (!CalendarSync.enabled(c)) {
            wm.cancelUniqueWork(NAME)
            return
        }
        val req = PeriodicWorkRequestBuilder<Worker>(EVERY_MINUTES, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        wm.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, req)
    }

    /** One refresh if it applies. Blocks. Returns the log line, or null when it doesn't apply (not on board, switch off). */
    fun runOnce(app: Application): String? {
        runCatching { io.github.mrarron.royalpricecheck.watch.WatchSeenStore.observeClock(app) }   // every wake looks at the zone
        if (!CalendarSync.enabled(app)) return null
        if (AppPhase.current(app) != TripPhase.Phase.ONBOARD) return null
        val account = RoyalAccount.current(app)?.takeIf { it.cruiseLine == "royal" }
            ?: return "skipped: no Royal login saved"
        val s = CruiseHome.store(app).sailing() ?: return "skipped: no sailing downloaded"
        val started = System.currentTimeMillis()
        // A slow link (the ship's Wi-Fi at the end of a trip took 2.5 min a refresh): ask Royal every 3 hours, not every hour.
        io.github.mrarron.royalpebble.settings.RefreshPacing.skip(started, lastRunAt(app), lastDownloadMs(app))?.let { return it }
        app.getSharedPreferences("at_sea_pacing", Context.MODE_PRIVATE).edit().putLong("last_run_at", started).apply()
        val outcome = RoyalSync.run(app, RoyalParse.Ship(s.shipCode, s.shipName), s.sailDate,
            DownloadService.Login(account.email, account.password), withCatalog = false, why = "at-sea refresh", makeActive = false)
        return when (outcome) {
            is DownloadOutcome.Done -> {
                ScheduleRefresh.afterDownload(app, CruiseHome.store(app), outcome)
                WatchHost.storeChanged(app, "at-sea refresh")
                "refreshed ${s.shipCode} ${s.sailDate} in ${System.currentTimeMillis() - started} ms: ${outcome.summary}"
            }
            is DownloadOutcome.Failed -> "FAILED: ${outcome.error}"
            is DownloadOutcome.Fresh -> "not needed: downloaded ${outcome.minutesAgo} min ago"
        }
    }

    private fun lastRunAt(c: Context) = c.getSharedPreferences("at_sea_pacing", Context.MODE_PRIVATE).getLong("last_run_at", 0)
    private fun lastDownloadMs(c: Context) = c.getSharedPreferences("royal_sync", Context.MODE_PRIVATE).getLong("last_download_ms", 0)

    class Worker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
        override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
            val app = applicationContext as Application
            val line = runCatching { runOnce(app) }.getOrElse { "failed unexpectedly (${it::class.java.simpleName})" }
            if (line != null) WatchHost.logApp(app, "at-sea", line)
            Result.success()
        }
    }
}
