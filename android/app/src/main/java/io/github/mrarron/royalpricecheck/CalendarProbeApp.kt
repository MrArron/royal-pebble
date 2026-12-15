package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import io.github.mrarron.royalpebble.royal.CalendarProbe
import io.github.mrarron.royalpebble.royal.CalendarVariants
import io.github.mrarron.royalpebble.royal.RoyalClient
import io.github.mrarron.royalpebble.royal.ShipSession
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import io.github.mrarron.royalpricecheck.watch.WatchHost
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.concurrent.TimeUnit

/**
 * Settings > Ship Wi-Fi > Calendar probe: [CalendarProbe]'s steps back to back, each as a `probe` line in the
 * test log, then (with Repeat on) the same calendar call every 5 minutes for an hour (step 7, [Worker]) to see
 * whether a refusal wears off. Read only. If a variation works where the normal request is refused, it is kept
 * ([CalendarFix]) and flagged with a notification, a banner and a `calendar-fix` log line.
 */
object CalendarProbeApp {
    const val REPEAT_EVERY_MIN = 5L
    const val REPEAT_COUNT = 12
    private fun sp(c: Context) = c.getSharedPreferences("calendar_probe", Context.MODE_PRIVATE)

    /** Runs the steps now. Blocks; call off the main thread. Returns the lines for the screen. */
    fun run(app: Application, repeat: Boolean): List<String> {
        val account = RoyalAccount.current(app)
        val saved = ShipSession.decode(PasswordVault.shipTestSession(app))
        val email = account?.email ?: saved?.email ?: return listOf("Save your Royal login first (Settings > Account).")
        val sailing = CruiseHome.store(app).sailing() ?: return listOf("Download your sailing first.")
        val date8 = sailing.sailDate.replace("-", "")
        fun log(text: String) = WatchHost.logApp(app, "probe", text)
        log("start: net=${ProbeNet.kind(app)}, repeat=${if (repeat) "on" else "off"}, saved sign-in ${if (saved != null) "yes" else "no"}, " +
            "locked-in=${CalendarFix.locked(app) ?: "none"}")
        val probe = CalendarProbe(
            ProbeNet.transports(app),
            login = { account?.password?.let { RoyalClient(UrlConnectionTransport(20_000)).login(email, it) } },
            log = ::log,
        )
        val useSaved = saved?.takeIf {
            it.email.equals(email, true) && it.shipCode == sailing.shipCode && it.date8 == date8 &&
                (io.github.mrarron.royalpebble.royal.RoyalParse.expiresAtMs(it.token)?.let { e -> e > System.currentTimeMillis() } ?: true)
        }
        val lines = probe.run(useSaved, email, sailing.shipCode, date8, LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE))
        val worked = probe.worked()
        if (worked.isNotEmpty()) {
            CalendarFix.setFound(app, worked.map { CalendarFix.Found(it.key, it.label) })
            log("RESULT: worked where the normal request is refused: " + worked.joinToString("; ") { it.key })
            CalendarFix.flag(app, "Calendar probe: found a way that works",
                "These worked where the normal request is refused: " + worked.joinToString("; ") { it.label } + ". Open Settings > Ship Wi-Fi to lock one in.")
        } else {
            log("RESULT: nothing worked where the normal request is refused")
        }
        if (repeat) startRepeat(app)
        return lines + (if (worked.isNotEmpty()) listOf("FOUND: " + worked.joinToString("; ") { it.label }) else listOf("Nothing worked that the normal request couldn't do.")) +
            (if (repeat) listOf("Repeat: the same call every $REPEAT_EVERY_MIN min for ${REPEAT_COUNT * REPEAT_EVERY_MIN / 60} h (probe lines in the log).") else emptyList())
    }

    // ---- step 7: the same call again every 5 minutes ----

    private fun startRepeat(c: Context) {
        sp(c).edit().putInt("left", REPEAT_COUNT).putLong("started", System.currentTimeMillis()).apply()
        enqueue(c)
    }

    fun stopRepeat(c: Context) {
        sp(c).edit().putInt("left", 0).apply()
        WorkManager.getInstance(c).cancelUniqueWork(Worker.NAME)
    }

    fun repeating(c: Context): Boolean = sp(c).getInt("left", 0) > 0

    private fun enqueue(c: Context) {
        val req = OneTimeWorkRequestBuilder<Worker>().setInitialDelay(REPEAT_EVERY_MIN, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(c).enqueueUniqueWork(Worker.NAME, ExistingWorkPolicy.REPLACE, req)
    }

    class Worker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
        override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
            val app = applicationContext as Application
            val p = sp(app)
            val left = p.getInt("left", 0)
            if (left <= 0) return@withContext Result.success()
            val n = REPEAT_COUNT - left + 1
            val minutes = (System.currentTimeMillis() - p.getLong("started", System.currentTimeMillis())) / 60_000
            p.edit().putInt("left", left - 1).apply()
            val line = runCatching {
                val s = ShipSession.decode(PasswordVault.shipTestSession(app)) ?: return@runCatching "no saved sign-in to ask with"
                val probe = CalendarProbe(listOf("default(${ProbeNet.kind(app)})" to UrlConnectionTransport(20_000)), login = { null }, log = {})
                val age = (System.currentTimeMillis() - s.savedAtMs) / 60_000
                val (_, text) = probe.once("7 repeat #$n at +$minutes min (sign-in ${age} min old) calendar", s)
                val found = CalendarFix.found(app).firstOrNull()?.let { CalendarVariants.byKey(it.key) }
                    ?.takeIf { it.key.startsWith("shape:") || it.key.startsWith("host:") }
                text + (found?.let { v -> "; " + probe.once("7 repeat #$n ${v.key}", s, v).second } ?: "")
            }.getOrElse { "7 repeat #$n failed (${it::class.java.simpleName})" }
            WatchHost.logApp(app, "probe", line)
            if (left - 1 > 0) enqueue(app)
            Result.success()
        }

        companion object { const val NAME = "calendar-probe-repeat" }
    }
}
