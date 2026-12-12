package io.github.mrarron.royalpricecheck

import android.app.Application

class RoyalPriceCheckApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifier.createChannels(this)
        runCatching { CalendarSync.reschedule(this) }
        // Remember the phone's UTC offset, so a move on board shows in Ready to sail and the test log.
        runCatching { io.github.mrarron.royalpricecheck.watch.WatchSeenStore.observeClock(this) }
    }
}
