package io.github.mrarron.royalpricecheck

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
import io.github.mrarron.royalpebble.settings.RetryPolicy
import java.util.concurrent.TimeUnit

class CheckWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        // Ended sailings move to Past sailings, and the shown one follows the soonest still to come.
        io.github.mrarron.royalpricecheck.cruise.SailingUpkeep.run(c, "background check")
        if (!Prefs.hasConfig(c)) return@withContext Result.success()
        // On board the cruise planner's prices rarely matter and there's often no internet: skip, unless asked.
        if (AppPhase.current(c) == io.github.mrarron.royalpebble.settings.TripPhase.Phase.ONBOARD && !AppPhase.checksAtSea(c)) {
            io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "prices", "background check skipped: on board")
            return@withContext Result.success()
        }
        // Nothing booked now or later: no background check, unless a sailing's fare is watched (CheckGate).
        val gate = gate(c)
        if (gate.mode == io.github.mrarron.royalpebble.settings.CheckGate.Mode.SKIP) {
            io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "prices", "background check skipped: ${gate.why}")
            return@withContext Result.success()
        }
        val watchesOnly = gate.mode == io.github.mrarron.royalpebble.settings.CheckGate.Mode.SAILING_WATCHES_ONLY
        io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "prices", "background check: " +
            (if (watchesOnly) "sailing watches only (no sign-in)" else "full") + ", ${gate.why}")
        if (Prefs.useLatestScript(c)) PythonBridge.updateScript(c) // keeps the old copy on failure
        // The schedule refresh goes first when it's due (ScheduleRefresh: its own switch and limits), so the price
        // check below reuses its sign-in (RoyalSync.signIn): one sign-in to Royal for the whole background run.
        val isRetry = inputData.getBoolean(KEY_RETRY, false)
        if (isRetry) io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "prices", "retry (attempt 2) starting, ${RetryPolicy.DELAY_MIN} min after attempt 1")
        val refreshErrors = if (watchesOnly) emptyList() else runCatching { io.github.mrarron.royalpricecheck.cruise.ScheduleRefresh.runIfDue(c) }.getOrElse {
            io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "schedule", "background refresh failed unexpectedly (${it::class.java.simpleName})")
            emptyList()
        }
        val previous = Prefs.loadLastResult(c)
        val log = ArrayList<String>()
        val result = runCatching { PythonBridge.run(c, watchesOnly) { log.add(it) } }
            .getOrElse { RunResult.failure("${it::class.java.simpleName}: ${it.message}") }
        Prefs.saveLast(c, result, log)
        // Price watches, phone notifications and watch alerts; held during quiet hours.
        log.addAll(AlertDelivery.afterCheck(c, previous, result, background = true))
        Prefs.saveLast(c, result, log)
        // One retry, 5 minutes later, only when Royal could not be reached (never a loop; the retry never retries).
        val errors = refreshErrors + result.error
        val unreachable = errors.any { RetryPolicy.isUnreachable(it) }
        if (isRetry) {
            io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "prices", RetryPolicy.retryLine(errors))
        } else if (unreachable) {
            val retry = RetryPolicy.shouldRetry(errors, isRetry = false)
            io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "prices", RetryPolicy.firstAttemptLine(retry))
            if (retry) scheduleRetry(c)
        }
        Result.success()
    }

    companion object {
        private const val NAME = "periodic-price-check"
        private const val KEY_RETRY = "retry"
        private const val RETRY_NAME = "price-check-retry"

        /** The single retry: unique and KEEP, so two failed runs can never queue two. */
        private fun scheduleRetry(c: Context) {
            val req = androidx.work.OneTimeWorkRequestBuilder<CheckWorker>()
                .setInitialDelay(RetryPolicy.DELAY_MIN, TimeUnit.MINUTES)
                .setInputData(androidx.work.Data.Builder().putBoolean(KEY_RETRY, true).build())
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(c).enqueueUniqueWork(RETRY_NAME, androidx.work.ExistingWorkPolicy.KEEP, req)
        }

        /**
         * What a background check does now (CheckGate): the bookings the last full check saw and the kept sailings
         * with booking details, against the sailing watches. A sailing-watches-only check saves no bookings, which
         * is fine: it only runs when none of them is current or future. Pull down (a full check) finds new ones.
         */
        fun gate(c: Context): io.github.mrarron.royalpebble.settings.CheckGate.Decision {
            val last = Prefs.loadLastResult(c)
            val fromCheck = last?.takeIf { it.ok || it.bookings.isNotEmpty() }?.bookings?.map {
                io.github.mrarron.royalpebble.settings.CheckGate.Booked(it.sailDate, it.nights)
            }
            val kept = runCatching {
                io.github.mrarron.royalpricecheck.cruise.CruiseHome.store(c.applicationContext as android.app.Application).sailings()
                    .filter { it.sailing.hasBooking }
                    .map { io.github.mrarron.royalpebble.settings.CheckGate.Booked(it.sailing.lastDate ?: it.sailing.sailDate, null) }
            }.getOrDefault(emptyList())
            val booked = if (fromCheck == null && kept.isEmpty()) null else fromCheck.orEmpty() + kept
            return io.github.mrarron.royalpebble.settings.CheckGate.decide(booked,
                Prefs.priceWatches(c).count { it.isSailing }, java.time.LocalDate.now())
        }

        /** Prices > Checks > Run a background check now: the same work, once, for testing. */
        fun runOnce(c: Context) {
            val req = androidx.work.OneTimeWorkRequestBuilder<CheckWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(c).enqueueUniqueWork("one-price-check", androidx.work.ExistingWorkPolicy.KEEP, req)
            io.github.mrarron.royalpricecheck.watch.WatchHost.logApp(c, "prices", "background check asked for now (Run a background check now)")
        }

        fun schedule(c: Context, hours: Int) {
            val wm = WorkManager.getInstance(c)
            if (hours <= 0) {
                wm.cancelUniqueWork(NAME)
                return
            }
            val req = PeriodicWorkRequestBuilder<CheckWorker>(hours.toLong(), TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            wm.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.UPDATE, req)
        }
    }
}
