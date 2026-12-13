package io.github.mrarron.royalpricecheck.cruise

import android.content.Context
import io.github.mrarron.royalpricecheck.watch.WatchHost

/**
 * Keeps Trip > Your sailings tidy (CruiseStore.archiveEnded): a sailing whose last day has passed moves to
 * Past sailings, and when the one the app shows has ended (or none is shown) the soonest sailing still to
 * come is shown instead. Runs when the app opens, with each background check and after a download or a
 * removal. Writes `sailing` lines to the test log for what it did, and pushes the watch when the shown
 * sailing changed.
 */
object SailingUpkeep {
    /** Returns true when the shown sailing changed. */
    fun run(c: Context, why: String): Boolean {
        val app = c.applicationContext as android.app.Application
        val r = runCatching { CruiseHome.store(app).archiveEnded(java.time.LocalDate.now().toString()) }.getOrElse {
            WatchHost.logApp(app, "sailing", "tidy failed unexpectedly (${it::class.java.simpleName})")
            return false
        }
        r.archived.forEach { WatchHost.logApp(app, "sailing", "${it.shipCode} ${it.sailDate} ended: moved to Past sailings ($why)") }
        val to = r.switchedTo ?: return false
        WatchHost.logApp(app, "sailing", "app now follows ${to.shipCode} ${to.sailDate}, the soonest sailing still to come ($why)")
        WatchHost.storeChanged(app, "sailing switched (the shown one ended)")
        return true
    }
}
