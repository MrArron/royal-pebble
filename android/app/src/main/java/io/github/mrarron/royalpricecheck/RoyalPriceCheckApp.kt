package io.github.mrarron.royalpricecheck

import android.app.Application

class RoyalPriceCheckApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifier.createChannels(this)
        runCatching { CalendarSync.reschedule(this) }
        // Remember the phone's UTC offset, so a move on board shows in Ready to sail and the test log.
        runCatching { io.github.mrarron.royalpricecheck.watch.WatchSeenStore.observeClock(this) }
        // Phone reminders: plan the next 48 hours again every time the app starts.
        if (Prefs.phoneReminders(this)) Thread { PhoneReminderScheduler.reschedule(this, "app start") }.start()
    }
}
