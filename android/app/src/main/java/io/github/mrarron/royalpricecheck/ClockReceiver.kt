package io.github.mrarron.royalpricecheck

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.github.mrarron.royalpricecheck.watch.WatchSeenStore

/**
 * The phone's clock or time zone changed (the ship moved to another time zone). Looks at the offset right away, so the
 * move is logged when it happens and, on board, the watch is asked to plan its wakeups again, instead of both waiting
 * for the next time the app happens to be opened (seen at sea: the app noticed a zone change 2 h 49 min late).
 */
class ClockReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        runCatching { WatchSeenStore.observeClock(context.applicationContext) }
    }
}
